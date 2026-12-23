/* Account-scoped, optimistic synchronization for the existing financial row. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WealthSync = api;
})(globalThis, function () {
  'use strict';
  const copy = value => JSON.parse(JSON.stringify(value));
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const key = 'wealthcode_mvp_v1';
  const guestKey = key + '_guest';
  const accountKey = id => key + '_user_' + id;
  let sequence = 0;

  function transport(client) {
    return {
      async read(id) {
        const { data, error } = await client.from('user_financial_data')
          .select('data,updated_at').eq('user_id', id).maybeSingle();
        if (error) throw error;
        return data;
      },
      async write(id, data, base) {
        const stamp = new Date(Math.max(Date.now(), (Date.parse(base) || 0) + 1)).toISOString();
        let query;
        if (base) {
          query = client.from('user_financial_data').update({ data, updated_at: stamp })
            .eq('user_id', id).eq('updated_at', base);
        } else {
          query = client.from('user_financial_data').insert({ user_id: id, data, updated_at: stamp });
        }
        const { data: row, error } = await query.select('data,updated_at').maybeSingle();
        if (error?.code === '23505') return null;
        if (error) throw error;
        return row;
      }
    };
  }

  class Sync {
    constructor({ storage, remote, onData = () => {}, onStatus = () => {} }) {
      Object.assign(this, { storage, remote, onData, onStatus });
      this.id = null;
      this.dirty = false;
      this.conflict = false;
      this.revision = 0;
      this.running = null;
      this.refreshRequested = false;
      this.epoch = 0;
    }
    get(k) {
      const raw = this.storage.getItem(k);
      if (!raw) return null;
      try { return JSON.parse(raw); } catch { return null; }
    }
    backup(id, data, reason) {
      if (data == null) return;
      const prefix = key + '_backup_' + (id || 'guest') + '_';
      this.storage.setItem(prefix + Date.now() + '_' + (++sequence) + '_' + Math.random().toString(36).slice(2),
        JSON.stringify({ data, reason, time: new Date().toISOString() }));
    }
    backups(id) {
      const prefixes = [key + '_backup_' + (id || 'guest') + '_'];
      const result = [];
      for (let i = 0; i < this.storage.length; i++) {
        const k = this.storage.key(i);
        if (prefixes.some(p => k?.startsWith(p))) {
          const entry = this.get(k);
          if (entry?.data) result.push({ key: k, ...entry });
        }
      }
      return result.sort((a, b) => b.time.localeCompare(a.time));
    }
    store(data) {
      const k = this.id ? accountKey(this.id) : guestKey;
      const old = this.get(k);
      if (old && !equal(old, data)) this.backup(this.id, old, 'Previous local version');
      this.storage.setItem(k, JSON.stringify(data));
      if (this.id) this.storage.setItem(k + '_meta', JSON.stringify({ base: this.base, dirty: this.dirty }));
    }
    guest() {
      return this.get(guestKey) || this.get(key) || null;
    }
    saveGuest(data) { this.store(data); }
    close() {
      this.epoch++;
      this.id = null;
      this.running = null;
      this.dirty = false;
      this.conflict = false;
      this.refreshRequested = false;
    }
    async open(id, guest) {
      this.close();
      const epoch = this.epoch;
      this.id = id;
      this.onStatus('Loading cloud data…');
      try {
        const row = await this.remote.read(id);
        if (epoch !== this.epoch) return;
        const local = this.get(accountKey(id));
        const meta = this.get(accountKey(id) + '_meta');
        this.base = row?.updated_at || null;
        this.data = copy(local || row?.data || guest || {});
        this.dirty = !!(local && meta?.dirty);
        if (row && local && !equal(local, row.data) && (this.dirty || !meta)) {
          if (!meta || meta.base !== this.base) {
            this.dirty = true;
            this.conflict = true;
            this.backup(id, row.data, 'Cloud version at conflict');
          }
        } else if (row) {
          this.data = copy(row.data);
          this.dirty = false;
        }
        if (!row) this.dirty = true;
        if (local && row && !this.dirty && !equal(local, row.data)) this.backup(id, local, 'Local version before cloud load');
        this.store(this.data);
        this.onData(copy(this.data));
        if (this.conflict) this.onStatus('Versions differ. Choose which version to keep.');
        else {
          this.onStatus('Cloud sync is on');
          if (this.dirty) await this.flush();
        }
      } catch (error) {
        if (epoch === this.epoch) this.onStatus('Cloud load failed: ' + error.message);
        throw error;
      }
    }
    save(data) {
      if (!this.id) return this.saveGuest(data);
      this.data = copy(data);
      this.dirty = true;
      this.revision++;
      this.store(this.data);
      if (!this.conflict) return this.flush();
    }
    flush() {
      if (this.running) return this.running;
      const epoch = this.epoch;
      const work = async () => {
        while (this.id && this.dirty && !this.conflict && epoch === this.epoch) {
          const id = this.id, revision = this.revision, snapshot = copy(this.data);
          this.onStatus('Saving to cloud…');
          try {
            const row = await this.remote.write(id, snapshot, this.base);
            if (epoch !== this.epoch) return;
            if (!row) {
              this.conflict = true;
              const latest = await this.remote.read(id);
              if (epoch !== this.epoch) return;
              if (latest) this.backup(id, latest.data, 'Cloud version at conflict');
              this.onStatus('Versions differ. Choose which version to keep.');
              return;
            }
            this.base = row.updated_at;
            this.dirty = revision !== this.revision;
            this.store(this.data);
            if (!this.dirty) this.onStatus('Cloud sync is on · All changes saved');
          } catch (error) {
            if (epoch === this.epoch) this.onStatus('Saved locally · Cloud save failed: ' + error.message);
            return;
          }
        }
      };
      this.running = work().finally(() => {
        if (epoch !== this.epoch) return;
        this.running = null;
        if (this.refreshRequested) {
          this.refreshRequested = false;
          void this.refresh();
        }
      });
      return this.running;
    }
    async refresh() {
      if (!this.id) return;
      if (this.running) { this.refreshRequested = true; return; }
      const epoch = this.epoch;
      try {
        const row = await this.remote.read(this.id);
        if (epoch !== this.epoch || !row || row.updated_at === this.base) return;
        if (this.running) { this.refreshRequested = true; return; }
        if (this.dirty || this.conflict) {
          this.conflict = true;
          this.backup(this.id, row.data, 'Cloud version at conflict');
          this.onStatus('Versions differ. Choose which version to keep.');
          return;
        }
        this.base = row.updated_at;
        this.data = copy(row.data);
        this.store(this.data);
        this.onData(copy(this.data));
        this.onStatus('Cloud sync is on · Remote changes received');
      } catch (error) {
        if (epoch === this.epoch) this.onStatus('Cloud refresh failed: ' + error.message);
      }
    }
    async resolve(choice) {
      if (!this.id || !this.conflict) return;
      const epoch = this.epoch;
      const row = await this.remote.read(this.id);
      if (epoch !== this.epoch) return;
      if (row) this.backup(this.id, row.data, 'Cloud version before resolving');
      this.backup(this.id, this.data, 'Local version before resolving');
      this.base = row?.updated_at || null;
      this.conflict = false;
      if (choice === 'cloud' && row) {
        this.data = copy(row.data);
        this.dirty = false;
        this.store(this.data);
        this.onData(copy(this.data));
        this.onStatus('Cloud version loaded');
      } else {
        this.dirty = true;
        this.store(this.data);
        await this.flush();
      }
    }
  }
  return { Sync, transport, key, guestKey, accountKey };
});
