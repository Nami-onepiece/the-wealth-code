const test = require('node:test');
const assert = require('node:assert/strict');
const { Sync, key, guestKey, accountKey, transport } = require('../sync.js');
const clone = x => x == null ? x : JSON.parse(JSON.stringify(x));
class Storage {
  constructor() { this.map = new Map(); }
  get length() { return this.map.size; }
  key(i) { return [...this.map.keys()][i]; }
  getItem(k) { return this.map.get(k) ?? null; }
  setItem(k, v) { this.map.set(k, String(v)); }
}
class Remote {
  constructor() { this.rows = new Map(); this.clock = 0; this.fail = false; }
  async read(id) { return clone(this.rows.get(id) || null); }
  async write(id, data, base) {
    if (this.fail) throw Error('offline');
    const old = this.rows.get(id);
    if ((old?.updated_at || null) !== base) return null;
    const row = { data: clone(data), updated_at: new Date(++this.clock * 1000).toISOString() };
    this.rows.set(id, row);
    return clone(row);
  }
}
function setup(remote = new Remote(), storage = new Storage()) {
  const events = [];
  const sync = new Sync({ storage, remote, onData: d => events.push(d) });
  return { sync, storage, remote, events };
}
test('guest data survives first sign-in and account switching', async () => {
  const { sync, storage, remote } = setup();
  sync.save({ budget: { income: 123 } });
  await sync.open('a', sync.guest());
  assert.equal((await remote.read('a')).data.budget.income, 123);
  sync.close();
  await sync.open('b', {});
  assert.deepEqual((await remote.read('b')).data, {});
  assert.equal(JSON.parse(storage.getItem(guestKey)).budget.income, 123);
  assert.equal(JSON.parse(storage.getItem(accountKey('a'))).budget.income, 123);
});
test('remote changes reach another device without losing previous local versions', async () => {
  const remote = new Remote(), a = setup(remote), b = setup(remote);
  await a.sync.open('a', { n: 1 });
  await b.sync.open('a', {});
  await a.sync.save({ n: 2 });
  await b.sync.refresh();
  assert.deepEqual(b.events.at(-1), { n: 2 });
  assert.ok(b.sync.backups('a').some(x => x.data.n === 1));
});
test('stale writes pause and both versions remain recoverable', async () => {
  const remote = new Remote(), a = setup(remote), b = setup(remote);
  await a.sync.open('a', { n: 1 });
  await b.sync.open('a', {});
  await a.sync.save({ n: 2 });
  await b.sync.save({ n: 3 });
  assert.equal(b.sync.conflict, true);
  assert.equal((await remote.read('a')).data.n, 2);
  assert.ok(b.sync.backups('a').some(x => x.data.n === 2));
  await b.sync.resolve('local');
  assert.equal((await remote.read('a')).data.n, 3);
  assert.ok(b.sync.backups('a').some(x => x.data.n === 2));
});
test('offline edits survive reload and do not overwrite a changed cloud version', async () => {
  const a = setup();
  await a.sync.open('a', { n: 1 });
  a.remote.fail = true;
  await a.sync.save({ n: 2 });
  assert.equal(a.sync.dirty, true);
  a.sync.close();
  a.remote.fail = false;
  const base = (await a.remote.read('a')).updated_at;
  await a.remote.write('a', { n: 3 }, base);
  await a.sync.open('a', {});
  assert.equal(a.sync.conflict, true);
  await a.sync.resolve('cloud');
  assert.deepEqual(a.events.at(-1), { n: 3 });
  assert.ok(a.sync.backups('a').some(x => x.data.n === 2));
});
test('legacy local copies are preserved on a conflicting cloud load', async () => {
  const a = setup();
  a.storage.setItem(key, JSON.stringify({ n: 9 }));
  a.storage.setItem(accountKey('a'), JSON.stringify({ n: 2 }));
  await a.remote.write('a', { n: 1 }, null);
  await a.sync.open('a', a.sync.guest());
  assert.equal(a.sync.conflict, true);
  assert.equal(a.sync.data.n, 2);
  assert.equal(a.sync.guest().n, 9);
});
test('edits during an in-flight save are serialized', async () => {
  const a = setup();
  await a.sync.open('a', { n: 1 });
  const write = a.remote.write.bind(a.remote);
  let release;
  const gate = new Promise(r => { release = r; });
  let first = true;
  a.remote.write = async (...args) => {
    if (first) { first = false; await gate; }
    return write(...args);
  };
  const pending = a.sync.save({ n: 2 });
  a.sync.save({ n: 3 });
  release();
  await pending;
  assert.equal((await a.remote.read('a')).data.n, 3);
  assert.equal(a.sync.dirty, false);
});
test('remote transport uses compare-and-swap and handles duplicate inserts', async () => {
  const calls = [];
  const client = { from(table) {
    calls.push(['from', table]);
    const q = {
      update(v) { calls.push(['update', v]); return q; },
      insert(v) { calls.push(['insert', v]); return q; },
      eq(k, v) { calls.push(['eq', k, v]); return q; },
      select(v) { calls.push(['select', v]); return q; },
      async maybeSingle() { return { data: null, error: { code: '23505' } }; }
    };
    return q;
  }};
  const t = transport(client);
  assert.equal(await t.write('a', { n: 1 }, '2020-01-01T00:00:00Z'), null);
  assert.ok(calls.some(c => c[0] === 'eq' && c[1] === 'updated_at'));
  assert.equal(await t.write('a', {}, null), null);
  assert.ok(calls.some(c => c[0] === 'insert'));
});
