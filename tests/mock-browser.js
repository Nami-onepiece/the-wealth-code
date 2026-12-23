// Used only by the local browser test server.
(() => {
  let callback, channel, row = null;
  const user = { id: '11111111-1111-4111-8111-111111111111', email: 'test@example.invalid' };
  const copy = x => x == null ? x : JSON.parse(JSON.stringify(x));
  let time = 0;
  const auth = {
    onAuthStateChange(fn) { callback = fn; setTimeout(() => fn('INITIAL_SESSION', null), 0); return {}; },
    async getSession() { return { data: { session: null }, error: null }; },
    async signInWithPassword() {
      callback('SIGNED_IN', { user });
      return { data: { user, session: { user } }, error: null };
    },
    async signUp() { return { data: { user, session: null }, error: null }; },
    async signInWithOAuth() { return { data: {}, error: null }; },
    async signOut() { callback('SIGNED_OUT', null); return { error: null }; }
  };
  const client = {
    auth,
    from() {
      let op = 'read', value, filters = {};
      const q = {
        select() { return q; },
        eq(k, v) { filters[k] = v; return q; },
        insert(v) { op = 'insert'; value = v; return q; },
        update(v) { op = 'update'; value = v; return q; },
        async maybeSingle() {
          if (op === 'read') return { data: copy(row), error: null };
          if (op === 'insert' && row) return { data: null, error: { code: '23505' } };
          if (op === 'update' && row?.updated_at !== filters.updated_at) return { data: null, error: null };
          row = { data: copy(value.data), updated_at: value.updated_at };
          return { data: copy(row), error: null };
        }
      };
      return q;
    },
    channel() {
      channel = {
        on(_type, _filter, fn) { this.receive = fn; return this; },
        subscribe(fn) { fn('SUBSCRIBED'); return this; }
      };
      return channel;
    },
    async removeChannel() { channel = null; }
  };
  window.supabase = { createClient: () => client };
  window.__mock = {
    remote(data) {
      row = { data: copy(data), updated_at: new Date(Date.now() + (++time * 1000)).toISOString() };
      channel?.receive({ eventType: 'UPDATE', new: copy(row) });
    },
    row: () => copy(row)
  };
  window.alert = () => {};
  window.confirm = () => true;
})();
