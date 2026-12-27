// מאגר מקומי שעובד גם בלי אינטרנט ומסתנכרן עם Supabase כשיש חיבור.
// כל שינוי נשמר מיד בטלפון (localStorage) ונכנס לתור יציאה. הסנכרון דוחף את התור ומושך שינויים מהשרת.
(function () {
  const TABLES = ['gan_settings', 'gan_clients', 'gan_prices', 'gan_charges', 'gan_payments', 'gan_docs',
    'gan_workers', 'gan_jobs', 'gan_worker_payments'];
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

  function status() {
    if (!navigator.onLine) return { kind: 'offline', pending: outbox.length };
    if (syncing) return { kind: 'syncing', pending: outbox.length };
    if (lastError) return { kind: 'error', pending: outbox.length, error: lastError };
    if (outbox.length) return { kind: 'pending', pending: outbox.length };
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

  window.Store = { sb, all, get, put, remove, setting, setSetting, sync, status, uuid, session, resetLocal,
    onChange: fn => { listeners.add(fn); return () => listeners.delete(fn); }, TABLES };
})();
