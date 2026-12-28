// מאגר מקומי שעובד גם בלי אינטרנט ומסתנכרן עם Supabase כשיש חיבור.
// כל שינוי נשמר מיד בטלפון (localStorage) ונכנס לתור יציאה. הסנכרון דוחף את התור ומושך שינויים מהשרת.
(function () {
  const TABLES = ['gan_settings', 'gan_clients', 'gan_prices', 'gan_charges', 'gan_payments', 'gan_docs',
    'gan_workers', 'gan_jobs', 'gan_worker_payments', 'gan_expenses', 'gan_notes'];
  const BUCKET = 'gan-receipts';

  // תור קבצים (צילומי קבלות) ב-IndexedDB: נשמרים בטלפון ועולים לענן כשיש אינטרנט
  const idb = (() => {
    let p;
    const open = () => p = p || new Promise((res, rej) => {
      const r = indexedDB.open('gan_files', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('q');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    const tx = async (mode, fn) => {
      const db = await open();
      return new Promise((res, rej) => {
        const t = db.transaction('q', mode); const req = fn(t.objectStore('q'));
        t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error);
      });
    };
    return { put: (k, v) => tx('readwrite', s => s.put(v, k)), del: k => tx('readwrite', s => s.delete(k)),
      keys: () => tx('readonly', s => s.getAllKeys()), get: k => tx('readonly', s => s.get(k)) };
  })();
  let filesPending = 0;
  idb.keys().then(k => { filesPending = k.length; }).catch(() => {});
  const LS = 'gan_v1_';
  const sb = window.supabase.createClient(GAN_CONFIG.supabaseUrl, GAN_CONFIG.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });

  const load = (k, d) => { try { const v = localStorage.getItem(LS + k); return v ? JSON.parse(v) : d; } catch { return d; } };
  const save = (k, v) => localStorage.setItem(LS + k, JSON.stringify(v));

  const data = {};
  TABLES.forEach(t => { data[t] = load('t_' + t, {}); });
  let outbox = load('outbox', []);
  let lastPull = load('lastPull', {});
  const listeners = new Set();
  let syncing = false, syncAgain = false, lastError = null;

  function persist(t) { save('t_' + t, data[t]); }
  function emit() { listeners.forEach(fn => { try { fn(); } catch (e) { console.error(e); } }); }

  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

  function all(t) { return Object.values(data[t]).filter(r => !r.deleted); }
  function get(t, id) { const r = data[t][id]; return r && !r.deleted ? r : null; }

  function put(t, row) {
    if (!row.id) row.id = uuid();
    if (row.deleted === undefined) row.deleted = false;
    const clean = { ...row }; delete clean.updated_at;
    data[t][row.id] = { ...(data[t][row.id] || {}), ...clean };
    persist(t);
    outbox = outbox.filter(o => !(o.t === t && o.id === row.id));
    outbox.push({ t, id: row.id });
    save('outbox', outbox);
    emit();
    sync();
    return data[t][row.id];
  }
  function remove(t, id) { const r = data[t][id]; if (r) put(t, { ...r, deleted: true }); }

  function setting(id, fallback) { const r = data.gan_settings[id]; return r && !r.deleted ? r.data : fallback; }
  function setSetting(id, value) { return put('gan_settings', { id, data: value }); }

  async function session() { const { data: s } = await sb.auth.getSession(); return s.session; }

  async function sync() {
    if (syncing) { syncAgain = true; return; }
    if (!navigator.onLine) { emit(); return; }
    const s = await session();
    if (!s) return;
    syncing = true; emit();
    try {
      // 0. קבצים
      const fkeys = await idb.keys(); filesPending = fkeys.length;
      for (const k of fkeys) {
        const blob = await idb.get(k);
        const { error } = await sb.storage.from(BUCKET).upload(k, blob, { upsert: true, contentType: blob.type || 'image/jpeg' });
        if (error) throw error;
        await idb.del(k); filesPending--;
      }
      // 1. דחיפה
      while (outbox.length) {
        const batch = outbox.slice(0, 50);
        const byTable = {};
        batch.forEach(o => { const r = data[o.t][o.id]; if (r) (byTable[o.t] = byTable[o.t] || []).push(stripLocal(r)); });
        for (const t of Object.keys(byTable)) {
          const { error } = await sb.from(t).upsert(byTable[t]);
          if (error) throw error;
        }
        const done = new Set(batch.map(o => o.t + ':' + o.id));
        outbox = outbox.filter(o => !done.has(o.t + ':' + o.id));
        save('outbox', outbox);
      }
      // 2. משיכה
      for (const t of TABLES) {
        let q = sb.from(t).select('*').order('updated_at', { ascending: true }).limit(1000);
        if (lastPull[t]) q = q.gte('updated_at', lastPull[t]);
        const { data: rows, error } = await q;
        if (error) throw error;
        const pending = new Set(outbox.filter(o => o.t === t).map(o => o.id));
        rows.forEach(r => { if (!pending.has(r.id)) data[t][r.id] = r; });
        if (rows.length) { lastPull[t] = rows[rows.length - 1].updated_at; persist(t); }
      }
      save('lastPull', lastPull);
      save('lastSyncAt', Date.now());
      lastError = null;
    } catch (e) {
      console.warn('sync failed', e);
      lastError = e.message || String(e);
    } finally {
      syncing = false; emit();
      if (syncAgain) { syncAgain = false; setTimeout(sync, 50); }
    }
  }
  function stripLocal(r) { const c = { ...r }; delete c.updated_at; return c; }

  async function queueFile(path, blob) { await idb.put(path, blob); filesPending++; emit(); sync(); }
  async function fileUrl(path) {
    const local = await idb.get(path).catch(() => null);
    if (local) return URL.createObjectURL(local);
    if (!navigator.onLine) return null;
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(path, 3600);
    return error ? null : data.signedUrl;
  }

  function status() {
    const n = outbox.length + filesPending;
    if (!navigator.onLine) return { kind: 'offline', pending: n };
    if (syncing) return { kind: 'syncing', pending: n };
    if (lastError) return { kind: 'error', pending: n, error: lastError };
    if (n) return { kind: 'pending', pending: n };
    return { kind: 'ok', pending: 0, at: load('lastSyncAt', null) };
  }

  function resetLocal() {
    TABLES.forEach(t => { data[t] = {}; localStorage.removeItem(LS + 't_' + t); });
    outbox = []; lastPull = {};
    ['outbox', 'lastPull', 'lastSyncAt'].forEach(k => localStorage.removeItem(LS + k));
    emit();
  }

  window.addEventListener('online', () => sync());
  window.addEventListener('offline', () => emit());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  setInterval(() => { if (!document.hidden) sync(); }, 60000);

  window.Store = { sb, all, get, put, remove, setting, setSetting, sync, status, uuid, session, resetLocal, queueFile, fileUrl,
    onChange: fn => { listeners.add(fn); return () => listeners.delete(fn); }, TABLES };
})();
