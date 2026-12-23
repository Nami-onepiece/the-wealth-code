import { defaults, validatePlan, calculate } from './model.mjs';
const $ = id => document.getElementById(id);
const client = window.supabase.createClient(
  'https://evjikpdkugmbvjoppxxc.supabase.co',
  'sb_publishable_IUfgdVXHxMjJLgx5XoAnqA_wMT8RkMM'
);
const usd = n => new Intl.NumberFormat('en-US', { style:'currency', currency:'USD', maximumFractionDigits:0 }).format(n);
const groups = [
  ['กระแสเงินสด', [['income','รายได้ / เดือน'],['essentials','รายจ่ายจำเป็น / เดือน'],['flexible','รายจ่ายยืดหยุ่น / เดือน']]],
  ['หนี้สิน', [['debt','ยอดหนี้รวม'],['apr','ดอกเบี้ยต่อปี (%)'],['debtPayment','จ่ายหนี้ / เดือน']]],
  ['เงินออมและเป้าหมาย', [['savings','เงินออมปัจจุบัน'],['contribution','ออม / เดือน'],['goal','เป้าหมายเงินออม'],['months','ระยะเวลา (เดือน)'],['annualReturn','ผลตอบแทนสมมติ / ปี (%)']]]
];
let user = null, plan = { ...defaults }, record = null, conflict = null, report = null, authEpoch = 0;
let channel = null, saving = false, refreshTimer;
const storageKey = id => 'wealth_studio_v1_' + (id || 'guest');
function read(id) {
  try {
    const raw = localStorage.getItem(storageKey(id));
    if (!raw) return null;
    const value = JSON.parse(raw);
    value.plan = validatePlan(value.plan);
    return value;
  } catch { return null; }
}
function archive(id, value) {
  if (value) localStorage.setItem(storageKey(id) + '_backup_' + crypto.randomUUID(), JSON.stringify(value));
}
function backups() {
  const prefix = storageKey(user?.id) + '_backup_';
  const entries = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(prefix)) entries.push(key);
  }
  return entries;
}
function showBackups() {
  const select = $('backupSelect');
  select.replaceChildren(new Option('เลือกสำเนา', ''));
  backups().forEach((key, i) => select.add(new Option('สำเนา ' + (i + 1), key)));
}
function store(value) {
  localStorage.setItem(storageKey(user?.id), JSON.stringify(value)); record = value; showBackups();
}
function message(text) { $('notice').textContent = text; $('notice').classList.toggle('hidden', !text); }
function view(id) {
  const titles = { overview:'ภาพรวมการเงิน', scenarios:'จำลองสถานการณ์', reports:'รายงาน Pro', account:'บัญชีและสมาชิก' };
  if (!(id in titles)) id = 'overview';
  document.querySelectorAll('.view').forEach(el => el.classList.toggle('hidden', el.id !== id));
  document.querySelectorAll('[data-view]').forEach(el => {
    el.classList.toggle('active', el.dataset.view === id);
    if (el.dataset.view === id) el.setAttribute('aria-current','page'); else el.removeAttribute('aria-current');
  });
  $('heading').textContent = titles[id];
  if (location.hash !== '#' + id) history.replaceState(null, '', '#' + id);
}
document.querySelectorAll('[data-view]').forEach(el => el.addEventListener('click', () => view(el.dataset.view)));
$('accountShortcut').onclick = () => view('account');
window.addEventListener('hashchange', () => view(location.hash.slice(1)));
function buildFields() {
  for (const [title, fields] of groups) {
    const group = document.createElement('div'); group.className = 'group';
    const h = document.createElement('h3'); h.textContent = title; group.append(h);
    const grid = document.createElement('div'); grid.className = 'fields';
    for (const [key, label] of fields) {
      const l = document.createElement('label'); l.textContent = label;
      const input = document.createElement('input'); input.id = 'p_' + key; input.type = 'number';
      input.required = true; input.step = key === 'months' ? '1' : 'any';
      input.min = key === 'months' ? '1' : key === 'annualReturn' ? '-50' : '0';
      input.max = key === 'months' ? '600' : key === 'apr' || key === 'annualReturn' ? '100' : '1000000000000';
      l.append(input); grid.append(l);
    }
    group.append(grid); $('fields').append(group);
  }
}
function fill() { for (const [key] of groups.flatMap(g => g[1])) $('p_' + key).value = plan[key]; }
function clearReport() {
  report = null; $('reportPanel').classList.add('hidden'); $('download').classList.add('hidden');
  $('reportRows').replaceChildren();
}
function chart(rows, goal) {
  const max = Math.max(1, goal, ...rows.map(r => r.savings));
  const x = i => 12 + i / Math.max(1, rows.length - 1) * 336;
  const y = n => 180 - n / max * 158;
  const line = rows.map((r,i) => (i ? 'L' : 'M') + x(i).toFixed(2) + ',' + y(r.savings).toFixed(2)).join(' ');
  $('chart').innerHTML = `<svg viewBox="0 0 360 210" aria-hidden="true">
    <defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#75d6bc" stop-opacity=".32"/><stop offset="1" stop-color="#75d6bc" stop-opacity=".02"/></linearGradient></defs>
    ${[22,74,127,180].map(v => `<path d="M12 ${v} H348" stroke="#30434f" stroke-dasharray="3 4"/>`).join('')}
    <path d="${line} L348,180 L12,180 Z" fill="url(#area)"/>
    <path d="M12 ${y(goal)} H348" stroke="#e9c479" stroke-dasharray="5 4"/>
    <path d="${line}" fill="none" stroke="#75d6bc" stroke-width="2.5" stroke-linejoin="round"/>
    <text x="12" y="202" fill="#a0b1bc" font-size="10">0</text>
    <text x="348" y="202" text-anchor="end" fill="#a0b1bc" font-size="10">${rows.length-1} เดือน</text></svg>`;
}
function render() {
  const r = calculate(plan);
  $('cashLeft').textContent = usd(r.cashLeft);
  $('cashLeft').style.color = r.cashLeft < 0 ? 'var(--danger)' : '';
  $('emergency').textContent = r.emergencyMonths === null ? '—' : r.emergencyMonths.toFixed(1) + ' เดือน';
  $('payoff').textContent = r.payoffMonths === null ? '> 50 ปี' : r.payoffMonths + ' เดือน';
  $('projection').textContent = usd(r.projectedSavings);
  $('projectionSub').textContent = 'หลัง ' + plan.months + ' เดือน';
  chart(r.rows, plan.goal);
  $('insight').textContent = r.goalGap > 0
    ? 'ยังขาดเป้าหมายประมาณ ' + usd(r.goalGap)
    : 'ประมาณการเงินออมถึงเป้าหมายในช่วงแผน';
  fill(); scenario();
}
function update(next) {
  try {
    next = validatePlan(next);
    archive(user?.id, record);
    plan = next;
    store({ plan, base: record?.base ?? null, dirty: true });
    clearReport(); render(); message('บันทึกแผนในเครื่องแล้ว');
  } catch (e) { message('บันทึกไม่ได้ · ' + e.message); }
}
$('planForm').onsubmit = e => {
  e.preventDefault();
  const next = {};
  for (const [key] of groups.flatMap(g => g[1])) next[key] = Number($('p_' + key).value);
  update(next);
};
$('resetExample').onclick = () => {
  if (confirm('ใช้แผนตัวอย่าง? แผนก่อนหน้าจะเก็บเป็นสำเนาในเครื่อง')) update({ ...defaults });
};
function scenarioPlan() {
  return { ...plan,
    income: plan.income * (1 + Number($('incomeRange').value) / 100),
    flexible: plan.flexible * (1 + Number($('expenseRange').value) / 100),
    contribution: plan.contribution + Number($('saveRange').value)
  };
}
function scenario() {
  const inc = Number($('incomeRange').value), exp = Number($('expenseRange').value), save = Number($('saveRange').value);
  $('incomeOut').textContent = inc + '%'; $('expenseOut').textContent = exp + '%'; $('saveOut').textContent = usd(save);
  let a, b;
  try { a = calculate(plan); b = calculate(scenarioPlan()); }
  catch { $('comparison').textContent = 'ตัวเลขเกินขอบเขตที่รองรับ'; return; }
  $('comparison').replaceChildren();
  for (const [label, before, after] of [
    ['เงินเหลือต่อเดือน',usd(a.cashLeft),usd(b.cashLeft)],
    ['เงินออมปลายแผน',usd(a.projectedSavings),usd(b.projectedSavings)],
    ['ช่องว่างเป้าหมาย',usd(a.goalGap),usd(b.goalGap)]]) {
    const row = document.createElement('div'); row.className = 'compare-row';
    const l = document.createElement('span'); l.textContent = label;
    const v = document.createElement('strong'); v.textContent = before + ' → ' + after;
    row.append(l,v); $('comparison').append(row);
  }
}
for (const id of ['incomeRange','expenseRange','saveRange']) $(id).oninput = scenario;
$('clearScenario').onclick = () => {
  for (const id of ['incomeRange','expenseRange','saveRange']) $(id).value = 0;
  scenario();
};
$('applyScenario').onclick = () => {
  update(scenarioPlan()); view('overview');
};
function showConflict(remote) {
  conflict = remote;
  $('conflict').classList.toggle('hidden', !remote);
  if (remote) { message('พบแผน Cloud ที่ใหม่กว่า กรุณาเลือกเวอร์ชันในหน้าบัญชี'); view('account'); }
}
async function loadCloud() {
  if (!user) { message('เข้าสู่ระบบเพื่อใช้ Cloud'); return; }
  const id = user.id, epoch = authEpoch;
  const { data, error } = await client.from('studio_plans').select('plan,revision').eq('user_id',id).maybeSingle();
  if (epoch !== authEpoch) return;
  if (error) throw error;
  if (!data) { showConflict(null); $('cloudState').textContent = 'ยังไม่มีแผน Cloud'; return; }
  if (record?.base === data.revision) {
    $('cloudState').textContent = record.dirty ? 'มีการเปลี่ยนแปลงในเครื่อง รอกดบันทึก Cloud' : 'Cloud เป็นปัจจุบัน';
    return;
  }
  if (record?.dirty && record.base !== data.revision) { showConflict(data); return; }
  if (record?.dirty) { $('cloudState').textContent = 'มีการเปลี่ยนแปลงในเครื่อง รอกดบันทึก Cloud'; return; }
  archive(id, record);
  plan = validatePlan(data.plan);
  store({ plan, base:data.revision, dirty:false });
  showConflict(null); clearReport(); render();
  $('cloudState').textContent = 'โหลด Cloud แล้ว';
}
async function saveCloud() {
  if (!user) { message('เข้าสู่ระบบเพื่อบันทึก Cloud'); view('account'); return; }
  if (conflict) { view('account'); message('เลือกเวอร์ชันก่อนบันทึก'); return; }
  if (saving) return;
  saving = true;
  const id = user.id, epoch = authEpoch, snapshot = { ...plan }, base = record?.base ?? null;
  $('saveCloud').disabled = true;
  try {
    let result;
    if (base === null) {
      result = await client.from('studio_plans').insert({ user_id:id, plan:snapshot, revision:1 }).select('revision').maybeSingle();
    } else {
      result = await client.from('studio_plans').update({ plan:snapshot, revision:base+1, updated_at:new Date().toISOString() })
        .eq('user_id',id).eq('revision',base).select('revision').maybeSingle();
    }
    if (epoch !== authEpoch) return;
    if (result.error?.code === '23505' || (!result.error && !result.data)) {
      const { data, error } = await client.from('studio_plans').select('plan,revision').eq('user_id',id).single();
      if (error) throw error;
      showConflict(data); return;
    }
    if (result.error) throw result.error;
    const changed = JSON.stringify(plan) !== JSON.stringify(snapshot);
    store({ plan, base:result.data.revision, dirty:changed });
    $('cloudState').textContent = changed ? 'มีการเปลี่ยนแปลงใหม่ในเครื่อง' : 'บันทึก Cloud แล้ว';
    message('บันทึก Cloud แล้ว');
  } finally { saving = false; $('saveCloud').disabled = false; }
}
function subscribeCloud(id) {
  channel = client.channel('studio-plan-' + id).on('postgres_changes', {
    event:'*', schema:'public', table:'studio_plans', filter:'user_id=eq.' + id
  }, () => {
    clearTimeout(refreshTimer);
    const refresh = () => {
      if (user?.id !== id) return;
      if (saving) { refreshTimer = setTimeout(refresh, 500); return; }
      void run(loadCloud);
    };
    refreshTimer = setTimeout(refresh, 500);
  }).subscribe();
}
$('saveCloud').onclick = () => run(saveCloud);
$('loadCloud').onclick = () => run(loadCloud);
$('useCloud').onclick = () => run(async () => {
  if (!conflict) return;
  archive(user.id, record);
  plan = validatePlan(conflict.plan);
  store({ plan, base:conflict.revision, dirty:false });
  showConflict(null); clearReport(); render(); message('ใช้แผน Cloud แล้ว');
});
$('useLocal').onclick = () => run(async () => {
  if (!conflict) return;
  archive(user.id, { plan:conflict.plan, base:conflict.revision, dirty:false });
  store({ plan, base:conflict.revision, dirty:true });
  showConflict(null); await saveCloud();
});
$('importGuest').onclick = () => run(async () => {
  const guest = read(null);
  if (!guest) { message('ยังไม่มีแผน Guest ที่บันทึกไว้'); return; }
  if (confirm('นำเข้าแผน Guest? แผนปัจจุบันจะเก็บเป็นสำเนาในเครื่อง')) update(guest.plan);
});
$('importLegacy').onclick = () => run(async () => {
  if (!user) return;
  const id = user.id, epoch = authEpoch;
  const { data, error } = await client.from('user_financial_data').select('data').eq('user_id', id).maybeSingle();
  if (epoch !== authEpoch) return;
  if (error) throw error;
  if (!data?.data) { message('ไม่พบแผนเดิมในบัญชี'); return; }
  const old = data.data, b = old.budget || {}, s = old.savings || {};
  const num = x => Number.isFinite(Number(x)) ? Math.max(0, Number(x)) : 0;
  const debts = Array.isArray(old.debts) ? old.debts : [];
  const debt = debts.reduce((n, d) => n + num(d.balance), 0);
  const apr = debt ? debts.reduce((n, d) => n + num(d.balance) * num(d.apr), 0) / debt : 0;
  const next = validatePlan({ ...plan, income:num(b.income),
    essentials:['housing','utilities','food','transport','insurance'].reduce((n,k) => n + num(b[k]),0),
    flexible:num(b.other), debt, apr,
    debtPayment:num(b.payments) || debts.reduce((n,d) => n + num(d.min),0),
    savings:num(s.current), contribution:num(s.contribution), goal:num(s.target) || plan.goal
  });
  if (confirm('นำเข้าแผนเดิม? ระบบจะรวมยอดหนี้และใช้ดอกเบี้ยเฉลี่ยถ่วงน้ำหนัก แผนเดิมจะไม่เปลี่ยน')) update(next);
});
$('restoreBackup').onclick = () => run(async () => {
  const key = $('backupSelect').value;
  if (!key || !backups().includes(key)) return;
  const value = JSON.parse(localStorage.getItem(key));
  if (confirm('กู้คืนสำเนานี้? แผนปัจจุบันจะเก็บเป็นสำเนา')) update(validatePlan(value.plan));
});
async function run(fn) {
  try { await fn(); } catch (e) { message('ดำเนินการไม่สำเร็จ · ' + (e.message || 'กรุณาลองอีกครั้ง')); }
}
async function sessionChanged(session) {
  const next = session?.user || null;
  if (next?.id === user?.id) return;
  const epoch = ++authEpoch;
  clearTimeout(refreshTimer);
  if (channel) { void client.removeChannel(channel); channel = null; }
  user = next; conflict = null; clearReport(); showConflict(null);
  record = read(user?.id);
  showBackups();
  plan = { ...(record?.plan || defaults) };
  $('authForm').classList.toggle('hidden', !!user);
  $('signedIn').classList.toggle('hidden', !user);
  $('userEmail').textContent = user?.email || '';
  $('accountShortcut').textContent = user ? 'บัญชีของฉัน' : 'เข้าสู่ระบบ';
  $('billingState').textContent = user ? 'กำลังตรวจสอบสมาชิก…' : 'เข้าสู่ระบบเพื่อดูสถานะสมาชิก';
  $('cloudState').textContent = '';
  render();
  if (user) {
    await run(loadCloud);
    if (epoch !== authEpoch) return;
    subscribeCloud(user.id);
    await run(async () => {
      const status = await billing('status');
      if (epoch !== authEpoch) return;
      $('billingState').textContent = status.configured
        ? (status.pro ? 'สมาชิก Pro ใช้งานอยู่' : 'ยังไม่มีสมาชิก Pro') + (status.mode === 'test' ? ' · โหมดทดสอบ' : '')
        : 'ระบบรับชำระเงินยังไม่ได้กำหนดค่า';
    });
  }
}
async function billing(action) {
  const { data, error } = await client.functions.invoke('studio-billing', { body:{ action } });
  if (error) throw Error('ระบบสมาชิกยังไม่พร้อมหรือไม่สามารถเชื่อมต่อได้');
  return data;
}
async function redirectBilling(action) {
  if (!user) { view('account'); message('เข้าสู่ระบบก่อนจัดการสมาชิก'); return; }
  const epoch = authEpoch;
  const data = await billing(action);
  if (epoch !== authEpoch) return;
  const url = new URL(data.url);
  if (url.protocol !== 'https:' || !['checkout.stripe.com','billing.stripe.com'].includes(url.hostname)) throw Error('ลิงก์ชำระเงินไม่ถูกต้อง');
  location.assign(url.href);
}
$('checkout').onclick = () => run(() => redirectBilling('checkout'));
$('portal').onclick = () => run(() => redirectBilling('portal'));
$('upgrade').onclick = () => view('account');
$('authForm').onsubmit = e => {
  e.preventDefault(); void run(async () => {
    const { error } = await client.auth.signInWithPassword({ email:$('email').value.trim(), password:$('password').value });
    if (error) throw error;
    $('password').value = ''; message('เข้าสู่ระบบแล้ว');
  });
};
$('signup').onclick = () => run(async () => {
  if (!$('authForm').reportValidity()) return;
  const { data, error } = await client.auth.signUp({
    email:$('email').value.trim(), password:$('password').value,
    options:{ emailRedirectTo:location.origin + location.pathname }
  });
  if (error) throw error;
  $('password').value = '';
  message(data.session ? 'สมัครสมาชิกแล้ว' : 'ตรวจอีเมลเพื่อยืนยันบัญชี');
});
$('signout').onclick = () => run(async () => {
  const { error } = await client.auth.signOut({ scope:'local' });
  if (error) throw error;
  await sessionChanged(null); message('ออกจากระบบแล้ว แผนในเครื่องยังถูกเก็บไว้');
});
$('generateReport').onclick = () => run(async () => {
  if (!user) { view('account'); message('เข้าสู่ระบบเพื่อสร้างรายงาน Pro'); return; }
  const epoch = authEpoch, snapshot = JSON.stringify(plan);
  const { data, error } = await client.functions.invoke('studio-report', { body:{ plan } });
  if (error) throw Error('ต้องมีสมาชิก Pro ที่ใช้งานอยู่เพื่อสร้างรายงาน');
  if (epoch !== authEpoch || snapshot !== JSON.stringify(plan)) return;
  report = data; $('reportRows').replaceChildren();
  for (const row of data.rows) {
    const tr = document.createElement('tr');
    for (const v of [row.month, usd(row.savings), usd(row.debt)]) {
      const td = document.createElement('td'); td.textContent = v; tr.append(td);
    }
    $('reportRows').append(tr);
  }
  $('reportPanel').classList.remove('hidden'); $('download').classList.remove('hidden'); message('สร้างรายงานแล้ว');
});
$('download').onclick = () => {
  if (!report) return;
  const csv = ['month,savings_usd,debt_usd', ...report.rows.map(r =>
    [r.month, r.savings.toFixed(2), r.debt.toFixed(2)].join(','))].join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type:'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = 'wealth-studio-report.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
buildFields();
record = read(null); plan = { ...(record?.plan || defaults) }; render(); showBackups(); view(location.hash.slice(1));
if (new URLSearchParams(location.search).has('billing')) {
  message('กลับจาก Checkout แล้ว กรุณาตรวจสถานะสมาชิกในหน้าบัญชี');
  const url = new URL(location.href); url.searchParams.delete('billing'); history.replaceState(null, '', url);
  view('account');
}
client.auth.onAuthStateChange((_event, session) => setTimeout(() => void sessionChanged(session), 0));
client.auth.getSession().then(({ data, error }) => {
  if (error) message(error.message);
  else void sessionChanged(data.session);
}).catch(() => message('เชื่อมต่อระบบบัญชีไม่ได้'));
