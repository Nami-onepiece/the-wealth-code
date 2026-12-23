// Read-only service checks. No accounts or financial rows are created.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const vm = require('node:vm');
const { createClient } = vm.runInThisContext(fs.readFileSync(require.resolve('../vendor/supabase.js'), 'utf8') + ';supabase');
const url = 'https://evjikpdkugmbvjoppxxc.supabase.co';
const key = 'sb_publishable_IUfgdVXHxMjJLgx5XoAnqA_wMT8RkMM';
async function main() {
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const settings = await fetch(url + '/auth/v1/settings', { headers: { apikey: key } });
  assert.equal(settings.status, 200);
  const config = await settings.json();
  assert.equal(config.external.email, true);
  const session = await client.auth.getSession();
  assert.equal(session.data.session, null);
  const invalid = await client.auth.signInWithPassword({ email: randomUUID() + '@example.invalid', password: randomUUID() });
  assert.ok(invalid.error, 'Unknown credentials must be rejected');
  if (config.external.google) {
    const oauth = await client.auth.signInWithOAuth({ provider: 'google', options: { skipBrowserRedirect: true } });
    assert.ok(!oauth.error && oauth.data.url.startsWith(url + '/auth/v1/authorize'));
  }
  const read = await client.from('user_financial_data').select('user_id').eq('user_id', randomUUID()).maybeSingle();
  assert.ok(!read.error || read.error.code === '42501', 'Anonymous read must reach the Data API');
  assert.ok(!read.data, 'Anonymous client must not see the probe row');
  const channel = client.channel('wealthcode-probe-' + randomUUID())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'user_financial_data', filter: 'user_id=eq.' + randomUUID() }, () => {});
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Realtime subscription timed out')), 20000);
      channel.subscribe(status => {
        if (status === 'SUBSCRIBED') { clearTimeout(timer); resolve(); }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(timer); reject(Error(status)); }
      });
    });
  } finally {
    await client.removeChannel(channel);
    client.realtime.disconnect();
  }
  console.log('Live checks passed: Auth settings, invalid login rejection, OAuth URL, anonymous read protection, Realtime subscription.');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
