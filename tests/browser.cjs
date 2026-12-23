// Node 24+, Microsoft Edge or Chromium. Set BROWSER_BIN to override discovery.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const candidates = [process.env.BROWSER_BIN,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/chromium', '/usr/bin/google-chrome'];
const bin = candidates.find(p => p && fs.existsSync(p));
if (!bin) throw Error('Set BROWSER_BIN to an Edge or Chromium executable.');
const server = http.createServer((req, res) => {
  if (process.env.DEBUG_BROWSER) console.log('HTTP', req.url);
  const url = new URL(req.url, 'http://localhost');
  const name = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = path.resolve(root, '.' + name);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404).end(); return;
  }
  let body = fs.readFileSync(file);
  if (name === '/index.html' && url.searchParams.has('mock')) {
    body = Buffer.from(body.toString().replace('<script src="sync.js">', '<script src="tests/mock-browser.js"></script><script src="sync.js">'));
  }
  res.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' : name.endsWith('.html') ? 'text/html' : 'application/octet-stream');
  res.end(body);
});
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wealth-browser-'));
let browser, ws;
const delay = ms => new Promise(r => setTimeout(r, ms));
async function main() {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  console.log('Local test server ready');
  const port = server.address().port;
  browser = spawn(bin, ['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',
    '--remote-debugging-port=0','--user-data-dir=' + profile, 'about:blank'],
  { windowsHide: true, stdio: ['ignore','ignore','pipe'] });
  const endpoint = await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(Error('Browser startup timed out')), 20000);
    browser.stderr.on('data', chunk => {
      output += chunk;
      const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
    browser.on('error', reject);
    browser.on('exit', code => { clearTimeout(timer); reject(Error('Browser exited: ' + code)); });
  });
  const debug = new URL(endpoint);
  console.log('Browser debugger ready');
  const target = await (await fetch('http://' + debug.host + '/json/list')).json();
  ws = new WebSocket(target.find(t => t.type === 'page').webSocketDebuggerUrl);
  await Promise.race([new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }),
    delay(10000).then(() => { throw Error('Debugger connection timed out'); })]);
  console.log('Debugger connected');
  let id = 0;
  const pending = new Map(), errors = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id) {
      const p = pending.get(m.id); if (!p) return;
      pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      if (process.env.DEBUG_BROWSER) console.log(errors.at(-1));
    }
  };
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const n = ++id; pending.set(n, { resolve, reject });
      ws.send(JSON.stringify({ id: n, method, params }));
      setTimeout(() => { if (pending.delete(n)) reject(Error('CDP timed out: ' + method)); }, 15000).unref();
    });
  }
  async function evaluate(expression) {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  async function until(expression) {
    for (let i = 0; i < 100; i++) {
      try { if (await evaluate(expression)) return; } catch {}
      await delay(100);
    }
    throw Error('Timed out: ' + expression + ' errors=' + errors.join(','));
  }
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/?mock=1' });
  await until("typeof sync !== 'undefined' && !!sync");
  console.log('Application initialized');
  const result = await evaluate(`(async()=>{
    const set=(id,v)=>document.getElementById(id).value=v;
    const text=id=>document.getElementById(id).textContent;
    const checks={};
    set('income',4500);set('housing',1400);set('food',500);saveBudget();
    checks.budget=text('mLeft');
    set('dName','Card');set('dBalance',1200);set('dApr',12);set('dMin',100);addDebt();
    set('dBudget',200);calculateDebt();checks.debt=text('debtResult');
    set('sExpenses',1000);set('sCurrent',500);set('sMonths',3);set('sContribution',250);calcSavings();
    checks.savings=text('sResult');
    set('iStart',1000);set('iMonthly',100);set('iReturn',0);set('iYears',1);calcInvest();
    checks.invest=text('iResult');
    set('cBalance',250);set('cLimit',1000);calcCredit();checks.credit=text('cResult');
    set('medProvider','Clinic');set('medAmount',200);set('medDue','2027-02-15');makeMedical();
    checks.medical=text('medicalBillsList');
    set('coachInput','budget');askCoach();checks.coach=text('chat');
    set('authEmail','test@example.invalid');set('authPassword','password123');await signIn();
    await sync.flush();checks.cloud=__mock.row().data.budget.income;
    __mock.remote({...state,budget:{income:6000}});await new Promise(r=>setTimeout(r,50));
    checks.realtime=text('mIncome');
    await signOut();checks.guest=text('mIncome');
    return checks;
  })()`);
  assert.equal(result.budget, '$2,600');
  assert.match(result.debt, /months/);
  assert.match(result.savings, /\$3,000/);
  assert.match(result.invest, /\$2,200/);
  assert.match(result.credit, /25\.0%/);
  assert.match(result.medical, /Clinic/);
  assert.match(result.medical, /02\/15\/2027/);
  assert.match(result.coach, /4,500/);
  assert.equal(result.cloud, 4500);
  assert.equal(result.realtime, '$6,000');
  assert.equal(result.guest, '$4,500');
  assert.deepEqual(errors, []);
  console.log('Browser checks passed: budget, debt, savings, investment, credit, medical, coach, auth, cloud, realtime, sign-out.');
}
main().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  ws?.close(); browser?.kill(); server.close();
  await delay(500);
  // Remove only the temporary directory created above.
  if (path.dirname(profile) === path.resolve(os.tmpdir()) && path.basename(profile).startsWith('wealth-browser-')) {
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch {}
  }
});
