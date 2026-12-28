/* ניהול הגן – גרסה 1: לקוחות, מחירון, חיובים, תשלומים וקבלות, חובות, מסמכים ושליחה */
(function () {
  const S = window.Store, D = window.GAN_DEFAULTS;
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => { const n = parseFloat(String(v ?? '').replace(/[^\d.\-]/g, '')); return isNaN(n) ? 0 : n; };
  const money = n => (Math.round(num(n) * 100) / 100).toLocaleString('he-IL', { maximumFractionDigits: 2 }) + ' ₪';
  const todayISO = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const monthKey = iso => (iso || todayISO()).slice(0, 7);
  const fmtDate = iso => { if (!iso) return ''; const [y, m, d] = iso.slice(0, 10).split('-'); return `${d}/${m}/${y.slice(2)}`; };
  const monthName = key => { const [y, m] = key.split('-'); return new Intl.DateTimeFormat('he-IL', { month: 'long', year: 'numeric' }).format(new Date(+y, +m - 1, 1)); };
  const shiftMonth = (key, n) => { const [y, m] = key.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  const isAndroid = /Android/i.test(navigator.userAgent);

  // ---------- לוח עברי ----------
  const HEB_P = new Intl.DateTimeFormat('en-u-ca-hebrew', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const HEB_M = new Intl.DateTimeFormat('he-u-ca-hebrew', { month: 'long', timeZone: 'UTC' });
  const hparts = iso => { const o = {}; HEB_P.formatToParts(new Date(iso + 'T12:00:00Z')).forEach(p => o[p.type] = p.value); return { y: +o.year, m: o.month, d: +o.day }; };
  const gematria = n => { const L = [[400, 'ת'], [300, 'ש'], [200, 'ר'], [100, 'ק'], [90, 'צ'], [80, 'פ'], [70, 'ע'], [60, 'ס'], [50, 'נ'], [40, 'מ'], [30, 'ל'], [20, 'כ'], [10, 'י'], [9, 'ט'], [8, 'ח'], [7, 'ז'], [6, 'ו'], [5, 'ה'], [4, 'ד'], [3, 'ג'], [2, 'ב'], [1, 'א']];
    let s = ''; n %= 1000; for (const [v, l] of L) while (n >= v) { if (n === 15) { s += 'טו'; n = 0; break; } if (n === 16) { s += 'טז'; n = 0; break; } s += l; n -= v; }
    return s.length > 1 ? s.slice(0, -1) + '״' + s.slice(-1) : s + '׳'; };
  const hebStart = iso => addDays(iso, 1 - hparts(iso).d);                 // ראש חודש עברי (תאריך לועזי)
  const hebNext = start => { let d = addDays(start, 29); if (hparts(d).d !== 1) d = addDays(d, 1); return d; };
  const hebPrev = start => hebStart(addDays(start, -1));
  const hebKey = start => { const p = hparts(start); return `H${p.y}-${p.m}`; };
  const hebName = start => `${HEB_M.format(new Date(start + 'T12:00:00Z'))} ${gematria(hparts(start).y)}`;
  const isHebCycle = c => c.billing_cycle !== 'greg';                        // ברירת מחדל: חודש עברי

  const KIND = { monthly: 'קבוע חודשי', weekly: 'קבוע שבועי', once: 'חד-פעמי' };
  const KIND_COLOR = { monthly: 'mint', weekly: 'lilac', once: 'sun' };
  const METHODS = { cash: 'מזומן', bit: 'ביט', paybox: 'פייבוקס', transfer: 'העברה בנקאית' };
  const UNITS = { hour: 'לשעה', day: 'ליום', month: 'לחודש', job: 'לעבודה' };
  const CATS = { regular: 'שמרטפות ועזרה בבית', gan: 'תעריף גן', special: 'תעריף מיוחד' };
  const DOC_KINDS = { terms: 'תקנון', child_form: 'טופס פרטי ילד', agreement: 'הסכם לקוח קבוע', quote: 'הצעת מחיר' };
  const DOC_ICON = { terms: '📜', child_form: '🧒', agreement: '🤝', quote: '💬' };

  const biz = () => ({ ...D.business, ...S.setting('business', {}) });
  const prefs = () => ({ ...D.prefs, ...S.setting('prefs', {}) });
  const msgTpl = () => { const m = S.setting('messages', {}); const out = {}; Object.keys(D.messages).forEach(k => out[k] = { ...D.messages[k], ...(m[k] || {}) }); return out; };
  const docTpl = () => { const m = S.setting('docs', {}); const out = {}; Object.keys(D.docs).forEach(k => out[k] = { ...D.docs[k], ...(m[k] || {}) }); return out; };

  // ---------- חישובים ----------
  const clients = () => S.all('gan_clients').filter(c => c.status !== 'waiting').sort((a, b) => a.name.localeCompare(b.name, 'he'));
  const charges = () => S.all('gan_charges');
  const payments = () => S.all('gan_payments');
  function balance(clientId) {
    const c = charges().filter(x => x.client_id === clientId).reduce((s, x) => s + num(x.amount), 0);
    const p = payments().filter(x => x.client_id === clientId).reduce((s, x) => s + num(x.amount), 0);
    return c - p;
  }
  const clientName = id => (S.get('gan_clients', id) || {}).name || 'ללא לקוח';
  const childNames = c => (c.children || []).map(k => k.name).filter(Boolean).join(', ');
  const initials = n => (n || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('');

  function baseVars(client) {
    const b = biz();
    return {
      'שם': client ? client.name : '', 'ילדים': client ? childNames(client) : '', 'כתובת': client?.address || '',
      'שם_עסק': b.name, 'מספר_עוסק': b.osek, 'טלפון_עסק': b.phone, 'חתימה': b.signature || b.name,
      'תאריך': fmtDate(todayISO()), 'מחיר': client?.monthly_amount ? money(client.monthly_amount) : '',
    };
  }
  const fill = (tpl, vars) => String(tpl || '').replace(/\{([^{}]+)\}/g, (m, k) => (k in vars ? vars[k] : m));

  // ---------- כלי ממשק ----------
  function toast(msg, ms = 2200) {
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
    document.body.appendChild(t); setTimeout(() => t.remove(), ms);
  }
  const sheets = [];
  let pendingNav = null;
  function openSheet(html, mount) {
    const bg = document.createElement('div'); bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet"><div class="grab"></div>${html}</div>`;
    document.body.appendChild(bg);
    const entry = { bg, after: null, remove() { bg.querySelectorAll('video').forEach(v => v.pause()); bg.remove(); } };
    sheets.push(entry);
    history.pushState({ sheet: sheets.length }, '');
    const close = (after) => { entry.after = typeof after === 'function' ? after : null; if (sheets.includes(entry)) history.back(); };
    bg.addEventListener('click', e => { if (e.target === bg) close(); });
    mount && mount(bg.querySelector('.sheet'), close);
    return close;
  }
  window.addEventListener('popstate', () => {
    if (pendingNav) { const h = pendingNav; pendingNav = null; location.hash = h; return; }
    const top = sheets.pop();
    if (top) { top.remove(); if (top.after) setTimeout(top.after, 30); }
  });
  function go(hash) {
    if (sheets.length) { const n = sheets.length; sheets.splice(0).forEach(s => s.remove()); pendingNav = hash; history.go(-n); }
    else location.hash = hash;
  }
  function confirmSheet(text, okLabel, onOk, danger = true) {
    openSheet(`<h2>${esc(text)}</h2><div class="actions"><button class="btn ${danger ? 'danger' : ''}" data-ok>${esc(okLabel)}</button><button class="btn secondary" data-no>ביטול</button></div>`,
      (el, close) => { $('[data-no]', el).onclick = () => close(); $('[data-ok]', el).onclick = () => close(onOk); });
  }
  const clientOptions = (sel) => `<option value="">בחרו לקוח…</option>` + clients().map(c => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  function formData(form) { const o = {}; new FormData(form).forEach((v, k) => { o[k] = typeof v === 'string' ? v.trim() : v; }); return o; }

  // ---------- שליחה ----------
  function normPhone(p) {
    let d = String(p || '').replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('0')) d = '972' + d.slice(1);
    return d;
  }
  function openWhatsApp(phone, text, app) {
    const p = normPhone(phone); const t = encodeURIComponent(text);
    if (isAndroid && app !== 'any') {
      const pkg = app === 'business' ? 'com.whatsapp.w4b' : 'com.whatsapp';
      const fallback = encodeURIComponent(`https://wa.me/${p}?text=${t}`);
      location.href = `intent://send/?${p ? 'phone=' + p + '&' : ''}text=${t}#Intent;scheme=whatsapp;package=${pkg};S.browser_fallback_url=${fallback};end`;
    } else {
      window.open(`https://wa.me/${p}?text=${t}`, '_blank');
    }
  }
  function sendWhatsApp(phone, text) {
    const pref = prefs().wa_app;
    if (pref === 'regular' || pref === 'business' || !isAndroid) return openWhatsApp(phone, text, pref === 'business' ? 'business' : 'regular');
    openSheet(`<h2>לשלוח מאיזה וואטסאפ?</h2><div class="actions">
      <button class="btn wa" data-a="regular">וואטסאפ רגיל</button><button class="btn wa" data-a="business">וואטסאפ עסקי</button></div>
      <p class="hint" style="margin-top:12px">אפשר לקבוע ברירת מחדל בהגדרות.</p>`,
      (el, close) => $$('[data-a]', el).forEach(b => b.onclick = () => { const a = b.dataset.a; close(() => openWhatsApp(phone, text, a)); }));
  }
  function sendMail(to, subject, body) {
    location.href = `mailto:${encodeURIComponent(to || '')}?subject=${encodeURIComponent(subject || '')}&body=${encodeURIComponent(body || '')}`;
  }
  // חלון כתיבת הודעה: בחירת תבנית, עריכה ושליחה
  function compose({ client, key = 'general', vars = {}, subject, phone, email }) {
    const tpls = msgTpl();
    const allVars = () => ({ ...baseVars(client), ...vars });
    phone = phone ?? client?.phone; email = email ?? client?.email;
    openSheet(`<h2>הודעה ${client ? 'ל' + esc(client.name) : ''}</h2>
      <label class="f"><span>תבנית</span><select name="tpl">${Object.entries(tpls).map(([k, t]) => `<option value="${k}" ${k === key ? 'selected' : ''}>${esc(t.title)}</option>`).join('')}</select></label>
      <div class="inline"><label class="f"><span>טלפון</span><input name="phone" inputmode="tel" value="${esc(phone || '')}"></label>
        <label class="f"><span>מייל</span><input name="email" type="email" value="${esc(email || '')}"></label></div>
      <label class="f"><span>ההודעה (אפשר לערוך)</span><textarea class="tall" name="text"></textarea></label>
      <div class="actions"><button class="btn wa" data-wa>📱 וואטסאפ</button><button class="btn mail" data-mail>✉️ מייל</button><button class="btn secondary" data-copy>📋 העתק</button></div>`,
      (el, close) => {
        const ta = $('[name=text]', el), sel = $('[name=tpl]', el);
        const set = () => { ta.value = fill(tpls[sel.value].text, allVars()); };
        set(); sel.onchange = set;
        $('[data-wa]', el).onclick = () => { const ph = $('[name=phone]', el).value; close(() => sendWhatsApp(ph, ta.value)); };
        $('[data-mail]', el).onclick = async () => {
          const to = $('[name=email]', el).value.trim(); const subj = subject || tpls[sel.value].title + ' – ' + biz().name;
          if (prefs().mail_direct && to) {
            const btn = $('[data-mail]', el); btn.disabled = true; btn.textContent = 'שולח…';
            const r = await sendDirectMail(to, subj, ta.value);
            if (r.ok) return close(() => toast('המייל נשלח ✓'));
            btn.disabled = false; btn.textContent = '✉️ מייל';
            toast(r.error === 'offline' ? 'אין אינטרנט – פותח טיוטה בג׳ימייל' : 'השליחה הישירה לא הצליחה – פותח טיוטה', 3500);
          }
          close(() => sendMail(to, subj, ta.value));
        };
        $('[data-copy]', el).onclick = async () => { await navigator.clipboard.writeText(ta.value); toast('ההודעה הועתקה'); };
      });
  }

  // ---------- סטטוס סנכרון ----------
  function renderSync() {
    const st = S.status(); const el = $('#sync'); if (!el) return;
    const txt = { ok: 'מסונכרן', syncing: 'מסנכרן…', pending: `ממתין (${st.pending})`, offline: st.pending ? `לא מקוון · ${st.pending} ממתינים` : 'לא מקוון', error: 'שגיאת סנכרון' }[st.kind];
    el.className = 'sync ' + st.kind; el.innerHTML = `<span class="dot"></span>${txt}`;
    el.title = st.error || '';
  }

  // ---------- מסכים ----------
  const views = {};

  views.home = () => {
    const mk = monthKey(); const year = todayISO().slice(0, 4);
    const pay = payments();
    const monthIncome = pay.filter(p => monthKey(p.date) === mk).reduce((s, p) => s + num(p.amount), 0);
    const yearIncome = pay.filter(p => (p.date || '').startsWith(year)).reduce((s, p) => s + num(p.amount), 0);
    const ceiling = num(biz().ceiling) || 1; const pct = Math.min(100, yearIncome / ceiling * 100);
    const debtors = clients().map(c => ({ c, b: balance(c.id) })).filter(x => x.b > 0.009).sort((a, b) => b.b - a.b);
    const totalDebt = debtors.reduce((s, x) => s + x.b, 0);
    const noReceipt = pay.filter(p => !p.receipt_done);
    const hour = new Date().getHours();
    const hello = hour < 12 ? 'בוקר טוב' : hour < 17 ? 'צהריים טובים' : hour < 21 ? 'ערב טוב' : 'לילה טוב';
    return `
      <h2 style="margin-top:4px">${hello}${biz().owner ? ', ' + esc(biz().owner) : ''} ☀️</h2>
      ${!localStorage.getItem('gan_guide_seen') ? `<div class="card guide-hello"><div class="gh-text" data-go="#/guide">👋 חדשה כאן? יש מדריך וסרטוני הסבר קצרים <b>‹</b></div><button class="gh-x" data-act="guideHide" aria-label="סגירה">✕</button></div>` : ''}
      <div class="quick">
        <button data-go="#/gan"><span>🧸</span>גן</button>
        <button data-act="payment"><span>💰</span>תשלום</button>
        <button data-act="client"><span>👪</span>לקוח</button>
        ${babysitOn() ? '<button data-act="job"><span>📅</span>עבודה</button>' : '<button data-go="#/holidays"><span>🏖️</span>חופשים</button>'}
      </div>
      ${(() => { const t = todayISO(); const out = [];
        const nh = holidays().find(h => (h.end || h.start) >= t && daysUntil(h.start) <= 7);
        if (nh) out.push(`<div class="card" style="background:var(--sun-soft)"><div data-go="#/holidays" style="cursor:pointer">🏖️ <b>${holidayOn(t) === nh ? 'עכשיו חופש' : inDays(daysUntil(nh.start))}: ${esc(nh.title)}</b><div class="sub">${holRange(nh)}</div></div>
          <button class="btn wa small" data-act="holidayNotice" data-id="${nh.id}" style="margin-top:8px">📣 הודעה להורים${(nh.sent || []).length ? ` (נשלח ל-${nh.sent.length})` : ''}</button></div>`);
        birthdays().filter(x => daysUntil(x.n.date) <= 7).forEach(x => out.push(`<div class="card" data-go="#/birthdays" style="cursor:pointer;background:var(--lilac-soft)">🎂 <b>${esc(x.k.name)}</b> חוגג/ת ${x.n.age} ${inDays(daysUntil(x.n.date))} <span class="sub">(${esc(x.n.label)})</span></div>`));
        const y = ganYear(); if (y && hparts(t).m === 'Av' && (S.setting('gan_year', {}) || {}).opened !== HOL().ganYearOf(addDays(y.end, 1)).label)
          out.push(`<div class="card" data-act="yearEnd" style="cursor:pointer;background:var(--lilac-soft)">🎓 בראש חודש אלול מתחילה שנת גן חדשה – לחצו לסגירת שנה ופתיחת שנה ‹</div>`);
        return out.join(''); })()}
      ${(() => { const t = todayISO(); const kids = ganDay(t); const nS = kids.filter(x => x.length !== 'long').length; const hol = holidayOn(t);
        return `<h3 style="margin-top:4px">🧸 היום בגן</h3><div class="card gan-today" data-go="#/gan" style="cursor:pointer">
          ${kids.length ? `<div class="gt-head"><b>${kids.length} ילדים</b><span class="sub">${nS} קצר · ${kids.length - nS} ארוך</span><span class="gt-go">‹</span></div>
          <div class="kchips">${kids.map(x => `<span class="kchip ${x.length === 'long' ? 'long' : 'short'}">${esc(x.name)}${x.allergies ? ' ⚠️' : ''}</span>`).join('')}</div>`
          : `<div class="empty" style="padding:6px">${hol ? '🏖️ חופש: ' + esc(hol.title) : 'אין ילדים היום'}</div>`}</div>`; })()}
      ${(() => { if (!babysitOn()) return ''; const tj = jobs().filter(j => j.date === todayISO() && j.status !== 'cancelled').sort((a, b) => (a.start_time || '').localeCompare(b.start_time || ''));
        const tm = jobs().filter(j => j.date === addDays(todayISO(), 1) && j.status !== 'cancelled').length;
        if (!tj.length && !tm) return '';
        return `<h3 style="margin-top:4px">היום ביומן השמרטפות</h3><div class="list">${tj.length ? tj.map(j => jobRow(j)).join('') : '<div class="empty" style="padding:16px">אין עבודות היום</div>'}</div>
          ${tm ? `<div class="hint" data-go="#/journal?d=${addDays(todayISO(), 1)}" style="cursor:pointer;margin-top:-4px">מחר: ${tm} עבודות ‹</div>` : ''}`; })()}
      <div class="grid2">
        <div class="stat mint"><div class="label">הכנסה ב${esc(monthName(mk).split(' ')[0])}</div><div class="value">${money(monthIncome)}</div></div>
        <div class="stat coral" data-go="#/money?tab=debts" style="cursor:pointer"><div class="label">חובות פתוחים</div><div class="value">${money(totalDebt)}</div></div>
      </div>
      <div class="card" style="margin-top:12px">
        <div class="kv" style="border:0"><span>תקרת עוסק פטור ${year}</span><b>${money(yearIncome)} / ${money(ceiling)}</b></div>
        <div class="meter ${pct >= 100 ? 'over' : pct >= 85 ? 'warn' : ''}"><div style="width:${pct}%"></div></div>
        <div class="hint" style="margin:6px 0 0">${pct >= 85 ? '⚠️ מתקרבים לתקרה – כדאי לדבר עם רו״ח' : `נשארו ${money(Math.max(0, ceiling - yearIncome))} עד התקרה`}</div>
      </div>
      ${(() => { const hs = hebStart(todayISO()); const k = hebKey(hs); const done = new Set(charges().filter(x => x.month_key === k).map(x => x.client_id));
        const due = clients().filter(c => c.kind === 'monthly' && isHebCycle(c) && !done.has(c.id)).length;
        return due ? `<div class="card" data-act="monthly" data-cycle="hebrew" style="cursor:pointer;background:var(--mint-soft)">🌙 ${hparts(todayISO()).d === 1 ? 'היום ראש חודש' : 'חודש'} ${esc(hebName(hs))} – עוד לא חויבו <b>${due}</b> משפחות. לחצו לחיוב חודשי ‹</div>` : ''; })()}
      ${backupDue() ? `<div class="card" data-act="backup" style="cursor:pointer;background:var(--lilac-soft)">💾 עבר שבוע מהגיבוי האחרון – לחצו לגיבוי לדרייב</div>` : ''}
      ${noReceipt.length ? `<div class="card" data-go="#/money?tab=payments&noreceipt=1" style="cursor:pointer;background:var(--sun-soft)">🧾 <b>${noReceipt.length}</b> תשלומים עדיין בלי קבלה – לחצו להפקה</div>` : ''}
      <h3>מי חייב כסף</h3>
      <div class="list">${debtors.length ? debtors.slice(0, 8).map(({ c, b }) => `
        <div class="row" data-go="#/client/${c.id}"><div class="avatar">${esc(initials(c.name))}</div>
          <div class="main"><div class="title">${esc(c.name)}</div><div class="sub">${KIND[c.kind] || ''}</div></div>
          <div class="end debt">${money(b)}</div></div>`).join('') : '<div class="empty">אין חובות פתוחים 🎉</div>'}</div>
      ${debtors.length > 8 ? `<button class="btn secondary block" data-go="#/money?tab=debts">לכל החובות</button>` : ''}`;
  };

  views.clients = (q) => {
    const filter = q.get('kind') || ''; const search = q.get('q') || '';
    let list = clients();
    if (filter) list = list.filter(c => c.kind === filter);
    if (search) list = list.filter(c => (c.name + ' ' + (c.phone || '') + ' ' + childNames(c)).includes(search));
    return `
      <input type="search" id="csearch" placeholder="🔎 חיפוש לקוח, טלפון או ילד" value="${esc(search)}" style="margin-bottom:10px">
      <div class="chips">${[['', 'הכל'], ...Object.entries(KIND)].map(([k, l]) => `<button class="chip ${filter === k ? 'on' : ''}" data-kind="${k}">${l}</button>`).join('')}</div>
      <div class="list">${list.length ? list.map(c => { const b = balance(c.id); return `
        <div class="row" data-go="#/client/${c.id}"><div class="avatar">${esc(initials(c.name))}</div>
          <div class="main"><div class="title">${esc(c.name)}</div><div class="sub">${esc([KIND[c.kind], childNames(c)].filter(Boolean).join(' · '))}</div></div>
          <div class="end ${b > 0.009 ? 'debt' : ''}">${b > 0.009 ? money(b) : ''}</div></div>`; }).join('') : `<div class="empty">${clients().length ? 'לא נמצאו לקוחות' : 'עדיין אין לקוחות.<br>לחצו על + כדי להוסיף, או ייבאו מחשבונית ירוקה בהגדרות.'}</div>`}</div>
      <button class="btn block" data-act="client">+ לקוח חדש</button>`;
  };
  function mountClients(el, q) {
    const s = $('#csearch', el);
    if (s) {
      let t; s.oninput = () => { clearTimeout(t); t = setTimeout(() => { const p = new URLSearchParams(q); p.set('q', s.value); history.replaceState(null, '', '#/clients?' + p); render(true); }, 250); };
      if (q.get('q')) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
    }
    $$('[data-kind]', el).forEach(b => b.onclick = () => { const p = new URLSearchParams(q); p.set('kind', b.dataset.kind); location.hash = '#/clients?' + p; });
  }

  views.client = (q, id) => {
    const c = S.get('gan_clients', id); if (!c) return `<div class="empty">הלקוח לא נמצא</div>`;
    const b = balance(c.id);
    const tab = q.get('tab') || 'moves';
    const moves = [
      ...charges().filter(x => x.client_id === id).map(x => ({ ...x, _t: 'charge' })),
      ...payments().filter(x => x.client_id === id).map(x => ({ ...x, _t: 'payment' })),
    ].sort((a, b2) => (b2.date || '').localeCompare(a.date || '') || (b2.created_at || '').localeCompare(a.created_at || ''));
    const docs = S.all('gan_docs').filter(d => d.client_id === id).sort((a, b2) => (b2.created_at || '').localeCompare(a.created_at || ''));
    const custom = (c.custom_prices || []).filter(p => p.name);
    return `
      <div class="card">
        <div style="display:flex;gap:12px;align-items:center">
          <div class="avatar" style="width:52px;height:52px;font-size:20px">${esc(initials(c.name))}</div>
          <div style="flex:1"><div style="font-size:20px;font-weight:700">${esc(c.name)}</div>
            <span class="badge ${KIND_COLOR[c.kind] || ''}">${KIND[c.kind] || ''}</span></div>
          <button class="btn secondary small" data-act="editClient" data-id="${c.id}">✏️ עריכה</button>
        </div>
        <div style="margin-top:12px">
          ${c.phone ? `<div class="kv"><span>טלפון</span><a href="tel:${esc(c.phone)}">${esc(c.phone)}</a></div>` : ''}
          ${c.email ? `<div class="kv"><span>מייל</span><span>${esc(c.email)}</span></div>` : ''}
          ${c.address ? `<div class="kv"><span>כתובת</span><a target="_blank" href="https://waze.com/ul?q=${encodeURIComponent(c.address)}">${esc(c.address)}</a></div>` : ''}
          ${c.monthly_amount ? `<div class="kv"><span>מחיר חודשי</span><b>${money(c.monthly_amount)}</b></div>` : ''}
          ${custom.map(p => `<div class="kv"><span>מחיר אישי: ${esc(p.name)}</span><b>${money(p.amount)} ${UNITS[p.unit] || ''}</b></div>`).join('')}
          ${c.kind === 'monthly' ? `<div class="kv"><span>בהיעדרות</span><span>${c.absence_policy === 'deduct' ? `הנחה של ${money(c.absence_deduct)} ליום` : 'תשלום מלא'}</span></div>` : ''}
        </div>
      </div>
      <div class="grid2" style="margin-bottom:12px">
        <div class="stat ${b > 0.009 ? 'coral' : 'mint'}"><div class="label">${b > 0.009 ? 'חוב פתוח' : b < -0.009 ? 'זכות' : 'יתרה'}</div><div class="value">${money(Math.abs(b))}</div></div>
        <div class="stat lilac"><div class="label">ילדים</div><div class="value" style="font-size:17px">${esc(childNames(c) || '—')}</div></div>
      </div>
      <div class="actions" style="margin-top:0;margin-bottom:12px">
        <button class="btn wa" data-act="msg" data-id="${c.id}">📱 הודעה</button>
        <button class="btn" data-act="payment" data-id="${c.id}">💰 תשלום</button>
        ${babysitOn() ? `<button class="btn secondary" data-act="job" data-id="${c.id}">📅 עבודה</button>` : ''}
        <button class="btn secondary" data-act="charge" data-id="${c.id}">🧾 חיוב</button>
        <button class="btn secondary" data-act="doc" data-id="${c.id}">📄 מסמך</button>
        <button class="btn secondary" data-act="summary" data-id="${c.id}">📊 סיכום חודשי</button>
      </div>
      ${(c.children || []).length ? `<h3>הילדים</h3><div class="card">${c.children.map(k => `
        <div style="padding:6px 0;border-bottom:1px dashed var(--line)"><b>${esc(k.name || '')}</b> ${k.birth ? `<span class="badge">${esc(ageText(k.birth))}</span>` : ''}
          ${kidSchedule(k)}
          ${k.allergies ? `<div class="sub">⚠️ אלרגיות: ${esc(k.allergies)}</div>` : ''}${k.medical ? `<div class="sub">💊 ${esc(k.medical)}</div>` : ''}${k.notes ? `<div class="sub">${esc(k.notes)}</div>` : ''}</div>`).join('')}</div>` : ''}
      ${c.notes ? `<h3>הערות</h3><div class="card" style="white-space:pre-wrap">${esc(c.notes)}</div>` : ''}
      ${(() => { const ns = notes().filter(n => n.client_id === c.id).sort((a, b2) => b2.date.localeCompare(a.date) || (b2.created_at || '').localeCompare(a.created_at || '')).slice(0, 10);
        return ns.length ? `<h3>📝 הערות יומיות</h3><div class="list">${ns.map(n => `<div class="row"><div class="main"><div class="title">${esc(n.child_name || '')} · ${fmtDate(n.date).slice(0, 5)}</div><div class="sub" style="white-space:pre-wrap">${esc(n.text)}</div></div>
          ${c.phone ? `<div class="end"><a class="btn wa small" target="_blank" href="https://wa.me/${normPhone(c.phone)}?text=${encodeURIComponent(`${n.child_name} היום (${fmtDate(n.date).slice(0, 5)}): ${n.text}`)}">שליחה</a></div>` : ''}</div>`).join('')}</div>` : ''; })()}
      <div class="seg" style="margin-top:14px"><button class="${tab === 'moves' ? 'on' : ''}" data-tab="moves">תשלומים וחיובים</button><button class="${tab === 'docs' ? 'on' : ''}" data-tab="docs">מסמכים (${docs.length})</button></div>
      ${tab === 'moves' ? `<div class="list">${moves.length ? moves.map(moveRow).join('') : '<div class="empty">אין עדיין תנועות</div>'}</div>`
        : `<div class="list">${docs.length ? docs.map(docRow).join('') : '<div class="empty">לא נשלחו מסמכים</div>'}</div>`}`;
  };
  function ageText(birth) {
    const b = new Date(birth); if (isNaN(b)) return birth;
    const now = new Date(); let m = (now.getFullYear() - b.getFullYear()) * 12 + now.getMonth() - b.getMonth(); if (now.getDate() < b.getDate()) m--;
    if (m < 0) return ''; if (m < 24) return `${m} חודשים`; const y = Math.floor(m / 12); return `בן/בת ${y}`;
  }
  function moveRow(x) {
    if (x._t === 'charge') return `<div class="row" data-act="editCharge" data-id="${x.id}"><div style="font-size:22px">🧾</div>
      <div class="main"><div class="title">${esc(x.description || 'חיוב')}</div><div class="sub">${fmtDate(x.date)}</div></div><div class="end debt">+${money(x.amount)}</div></div>`;
    return `<div class="row" data-act="paymentInfo" data-id="${x.id}"><div style="font-size:22px">💰</div>
      <div class="main"><div class="title">תשלום · ${esc(METHODS[x.method] || x.method || '')}</div><div class="sub">${fmtDate(x.date)} ${x.receipt_done ? `· קבלה ${esc(x.receipt_no || '✓')}` : ''}</div></div>
      <div class="end credit">-${money(x.amount)}${x.receipt_done ? '' : '<div><span class="badge sun">חסרה קבלה</span></div>'}</div></div>`;
  }
  function docRow(d) {
    return `<div class="row" data-act="docActions" data-id="${d.id}"><div style="font-size:22px">${DOC_ICON[d.kind] || '📄'}</div>
      <div class="main"><div class="title">${esc(d.title || DOC_KINDS[d.kind])}</div><div class="sub">${esc(clientName(d.client_id))} · ${fmtDate((d.created_at || '').slice(0, 10))}</div></div>
      <div class="end">${d.kind === 'child_form' ? (d.form_received_at ? '<span class="badge mint">מולא ✓</span>' : '<span class="badge sun">ממתין</span>') : d.sent_at ? '<span class="badge mint">נשלח</span>' : ''}</div></div>`;
  }

  views.money = (q) => {
    const tab = q.get('tab') || 'payments'; const mk = q.get('m') || monthKey();
    const noR = q.get('noreceipt') === '1';
    const monthNav = `<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">
      <button class="btn secondary small" data-month="${shiftMonth(mk, -1)}">→</button><b style="flex:1;text-align:center">${monthName(mk)}</b>
      <button class="btn secondary small" data-month="${shiftMonth(mk, 1)}">←</button></div>`;
    let body = '';
    if (tab === 'payments') {
      let list = payments().filter(p => noR ? !p.receipt_done : monthKey(p.date) === mk).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      const sum = list.reduce((s, p) => s + num(p.amount), 0);
      body = `${noR ? '<div class="card">מציג תשלומים בלי קבלה מכל החודשים. <a href="#/money?tab=payments">לכל התשלומים</a></div>' : monthNav}
        <div class="stat mint" style="margin-bottom:12px"><div class="label">סה״כ התקבל</div><div class="value">${money(sum)}</div></div>
        <div class="list">${list.length ? list.map(p => `<div class="row" data-act="paymentInfo" data-id="${p.id}"><div class="avatar">${esc(initials(clientName(p.client_id)))}</div>
          <div class="main"><div class="title">${esc(clientName(p.client_id))}</div><div class="sub">${fmtDate(p.date)} · ${esc(METHODS[p.method] || '')}</div></div>
          <div class="end credit">${money(p.amount)}<div>${p.receipt_done ? '<span class="badge mint">קבלה ✓</span>' : '<span class="badge sun">חסרה קבלה</span>'}</div></div></div>`).join('') : '<div class="empty">אין תשלומים</div>'}</div>
        <button class="btn block" data-act="payment">+ רישום תשלום</button>`;
    } else if (tab === 'charges') {
      const list = charges().filter(c => monthKey(c.date) === mk).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      const sum = list.reduce((s, c) => s + num(c.amount), 0);
      body = `${monthNav}<div class="stat sun" style="margin-bottom:12px"><div class="label">סה״כ חיובים</div><div class="value">${money(sum)}</div></div>
        <div class="list">${list.length ? list.map(c => `<div class="row" data-act="editCharge" data-id="${c.id}"><div class="avatar">${esc(initials(clientName(c.client_id)))}</div>
          <div class="main"><div class="title">${esc(clientName(c.client_id))}</div><div class="sub">${fmtDate(c.date)} · ${esc(c.description || '')}</div></div>
          <div class="end">${money(c.amount)}</div></div>`).join('') : '<div class="empty">אין חיובים בחודש הזה</div>'}</div>
        <div class="actions"><button class="btn" data-act="charge">+ חיוב</button><button class="btn coral" data-act="monthly">🗓️ חיוב חודשי לקבועים</button></div>`;
    } else if (tab === 'expenses') {
      const list = expenses().filter(x => monthKey(x.date) === mk).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      const sum = list.reduce((s, x) => s + num(x.amount), 0);
      body = `${monthNav}<div class="stat coral" style="margin-bottom:12px"><div class="label">סה״כ הוצאות</div><div class="value">${money(sum)}</div></div>
        <div class="list">${list.length ? list.map(x => `<div class="row" data-act="expense" data-id="${x.id}"><div style="font-size:22px">${x.photo_path ? '📸' : '🧾'}</div>
          <div class="main"><div class="title">${esc(x.vendor || EXP_CATS[x.category] || 'הוצאה')}</div><div class="sub">${fmtDate(x.date)} · ${esc(EXP_CATS[x.category] || '')}</div></div>
          <div class="end debt">${money(x.amount)}</div></div>`).join('') : '<div class="empty">אין הוצאות בחודש הזה</div>'}</div>
        <div class="actions"><button class="btn coral" data-act="expense">📷 הוצאה חדשה</button><button class="btn secondary" data-go="#/reports">📊 דוחות</button></div>`;
    } else {
      const debtors = clients().map(c => ({ c, b: balance(c.id) })).filter(x => Math.abs(x.b) > 0.009).sort((a, b) => b.b - a.b);
      const total = debtors.filter(x => x.b > 0).reduce((s, x) => s + x.b, 0);
      body = `<div class="stat coral" style="margin-bottom:12px"><div class="label">סה״כ חובות פתוחים</div><div class="value">${money(total)}</div></div>
        <div class="list">${debtors.length ? debtors.map(({ c, b }) => `<div class="row" data-go="#/client/${c.id}"><div class="avatar">${esc(initials(c.name))}</div>
          <div class="main"><div class="title">${esc(c.name)}</div><div class="sub">${b < 0 ? 'יתרת זכות' : KIND[c.kind] || ''}</div></div>
          <div class="end ${b > 0 ? 'debt' : 'credit'}">${money(Math.abs(b))}${b > 0 && c.phone ? `<div><button class="btn wa small" data-act="debtRemind" data-id="${c.id}" style="margin-top:4px">💬 תזכורת</button></div>` : ''}</div></div>`).join('') : '<div class="empty">אין חובות פתוחים 🎉</div>'}</div>`;
    }
    return `<div class="seg">${[['payments', 'תשלומים'], ['charges', 'חיובים'], ['debts', 'חובות'], ['expenses', 'הוצאות']].map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>${body}`;
  };

  views.docs = (q) => {
    const kind = q.get('kind') || '';
    let list = S.all('gan_docs').sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    if (kind) list = list.filter(d => d.kind === kind);
    return `<div class="chips">${[['', 'הכל'], ...Object.entries(DOC_KINDS)].map(([k, l]) => `<button class="chip ${kind === k ? 'on' : ''}" data-dkind="${k}">${l}</button>`).join('')}</div>
      <div class="list">${list.length ? list.map(docRow).join('') : '<div class="empty">עדיין לא נוצרו מסמכים</div>'}</div>
      <div class="actions"><button class="btn" data-act="doc">+ מסמך חדש</button><button class="btn secondary" data-act="sendPriceList">🖼️ שליחת מחירון</button></div>`;
  };

  views.prices = () => {
    const list = S.all('gan_prices').sort((a, b) => (a.sort || 0) - (b.sort || 0) || a.name.localeCompare(b.name, 'he'));
    const groups = Object.keys(CATS).map(k => ({ k, items: list.filter(p => (p.category || 'regular') === k) })).filter(g => g.items.length);
    return `<p class="hint" style="margin-top:0">המחירון משמש למילוי אוטומטי של חיובים ולתמונת המחירון שנשלחת ללקוחות. מחיר אישי ללקוח מגדירים בכרטיס הלקוח.</p>
      ${groups.length ? groups.map(g => `<h3>${CATS[g.k]}</h3><div class="list">${g.items.map(p => `<div class="row" data-act="editPrice" data-id="${p.id}">
        <div class="main"><div class="title">${esc(p.name)}</div><div class="sub">${[p.per_child ? 'לכל ילד' : '', p.age_label ? 'גיל ' + p.age_label : ''].filter(Boolean).join(' · ')}</div></div>
        <div class="end">${money(p.amount)} <span class="sub">${UNITS[p.unit] || ''}</span></div></div>`).join('')}</div>`).join('') : '<div class="card empty">המחירון ריק. הוסיפו את המחירים שלכם 👇</div>'}
      <div class="actions"><button class="btn" data-act="editPrice">+ מחיר חדש</button><button class="btn secondary" data-act="sendPriceList">🖼️ מחירון כתמונה</button></div>`;
  };

  views.more = () => `
    <div class="list">
      ${[['#/guide', '📖', 'מדריך וסרטוני הסבר'], ['ganSettings', '🧸', 'מחירון ושעות הגן'], ['#/holidays', '🏖️', 'לוח חופשים'], ['yearEnd', '🎓', 'סגירת שנה ופתיחת שנה'],
        ...(babysitOn() ? [['#/journal', '📅', 'יומן שמרטפות ועבודות'], ['#/workers', '👩‍🍼', 'עובדות'], ['#/prices', '💲', 'מחירון שמרטפות ושירותים']] : []),
        ['#/docs', '📄', 'מסמכים'], ['#/reports', '📊', 'דוחות וסיכום שנתי'], ['modules', '🧩', 'חלקים באפליקציה'], ['business', '🏠', 'פרטי העסק'], ['messages', '💬', 'תבניות הודעה'], ['docTemplates', '📜', 'תבניות מסמכים'],
        ['waPref', '📱', 'וואטסאפ ברירת מחדל'], ['mailSettings', '✉️', 'שליחת מייל ישירה'], ['backup', '💾', 'גיבוי לגוגל דרייב'], ['import', '📥', 'ייבוא לקוחות (מחשבונית ירוקה / אקסל)'], ['export', '📤', 'ייצוא לאקסל'], ['members', '👥', 'מי מורשה להיכנס'],
        ['greenInvoice', '🟢', 'פתיחת חשבונית ירוקה']].map(([a, i, l]) =>
        `<div class="row" ${a.startsWith('#') ? `data-go="${a}"` : `data-act="${a}"`}><div style="font-size:22px">${i}</div><div class="main"><div class="title">${l}</div></div><div class="end">‹</div></div>`).join('')}
    </div>
    <div class="list"><div class="row" data-act="syncNow"><div style="font-size:22px">🔄</div><div class="main"><div class="title">סנכרון עכשיו</div><div class="sub" id="syncInfo"></div></div></div>
      <div class="row" data-act="logout"><div style="font-size:22px">🚪</div><div class="main"><div class="title">התנתקות</div><div class="sub" id="whoami"></div></div></div></div>
    <p class="hint" style="text-align:center">ניהול הגן · גרסה 5.0</p>`;
  function mountMore(el) {
    S.session().then(s => { const w = $('#whoami', el); if (w && s) w.textContent = s.user.email; });
    const st = S.status(); const i = $('#syncInfo', el);
    if (i) i.textContent = st.at ? 'סונכרן לאחרונה: ' + new Date(st.at).toLocaleString('he-IL') : (st.error || '');
  }

  // ---------- מדריך וסרטונים ----------
  const guide = () => window.GAN_GUIDE && Array.isArray(window.GAN_GUIDE.categories) ? window.GAN_GUIDE : null;
  const plain = h => String(h ?? '').replace(/<[^>]*>/g, '');
  views.guide = (q) => {
    const G = guide(); const search = (q.get('q') || '').trim();
    if (!G) return `<div class="card empty">המדריך עוד לא נטען. נסו שוב בעוד רגע, או בדקו את החיבור לאינטרנט.</div>`;
    const vids = G.videos || {}; const needle = search.toLowerCase();
    const match = t => !needle || [t.title, t.intro, ...(t.steps || []).map(plain), ...(t.tips || []).map(plain)].join(' ').toLowerCase().includes(needle);
    const cats = G.categories.map(c => ({ c, topics: (c.topics || []).filter(match) })).filter(x => x.topics.length);
    const topicHtml = t => { const v = t.video && vids[t.video] ? t.video : null; return `
      <details class="gtopic" id="gt-${esc(t.id)}"${search ? ' open' : ''}>
        <summary><span class="gt-title">${esc(t.title)}</span>${v ? '<span class="gt-badge">🎬</span>' : ''}<span class="gt-chev">‹</span></summary>
        <div class="gt-body">
          ${t.intro ? `<p class="gt-intro">${esc(t.intro)}</p>` : ''}
          ${(t.steps || []).length ? `<ol class="gt-steps">${t.steps.map(s => `<li>${s}</li>`).join('')}</ol>` : ''}
          ${(t.tips || []).length ? `<div class="gt-tips">${t.tips.map(x => `<div>💡 ${String(x).replace(/^\s*💡\s*/, '')}</div>`).join('')}</div>` : ''}
          ${v ? `<button class="btn small" data-act="video" data-v="${esc(v)}">▶️ צפייה בסרטון</button>` : ''}
        </div>
      </details>`; };
    return `
      <input type="search" id="gsearch" placeholder="🔎 חיפוש במדריך" value="${esc(search)}" style="margin-bottom:10px">
      ${Object.keys(vids).length ? `<h3>🎬 סרטוני הסבר</h3>
      <div class="vstrip">${Object.entries(vids).map(([id, v]) => `
        <button class="vcard" data-act="video" data-v="${esc(id)}">
          <span class="vthumb"><img src="videos/${esc(id)}.jpg" alt="" loading="lazy"><span class="vplay">▶</span></span>
          <span class="vtitle">${esc(v.title)}</span><span class="vdur">${esc(v.dur || '')}</span>
        </button>`).join('')}</div>` : ''}
      ${cats.length ? cats.map(({ c, topics }) => `
        <section class="gcat">
          <h2 class="gcat-h"><span>${esc(c.icon || '')}</span>${esc(c.title)}</h2>
          <div class="gcat-list">${topics.map(topicHtml).join('')}</div>
        </section>`).join('') : `<div class="card empty">${search ? 'לא נמצאו נושאים מתאימים' : 'המדריך ריק'}</div>`}`;
  };
  function mountGuide(el, q) {
    localStorage.setItem('gan_guide_seen', '1');
    const s = $('#gsearch', el);
    if (s) {
      let t; s.oninput = () => { clearTimeout(t); t = setTimeout(() => { const p = new URLSearchParams(q); p.set('q', s.value); p.delete('t'); history.replaceState(null, '', '#/guide?' + p); render(true); }, 250); };
      if (q.get('q')) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
    }
    const tid = q.get('t');
    if (tid && !q.get('q')) {
      const d = $$('details.gtopic', el).find(x => x.id === 'gt-' + tid);
      if (d) { d.open = true; setTimeout(() => d.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); }
    }
  }
  function playVideo(id) {
    if (!id) return;
    const G = guide(); const v = (G && G.videos && G.videos[id]) || {};
    openSheet(`<h2>🎬 ${esc(v.title || 'סרטון הסבר')}</h2>
      <div class="vplayer"><video src="videos/${esc(id)}.mp4" poster="videos/${esc(id)}.jpg" controls autoplay playsinline preload="auto"></video></div>
      <p class="hint" style="text-align:center">הסרטון נטען מהאינטרנט – צריך חיבור כדי לצפות בו.</p>
      <button class="btn secondary block" data-close>סגירה</button>`, (el, close) => {
      const vid = $('video', el); const p = vid.play(); if (p && p.catch) p.catch(() => {});
      $('[data-close]', el).onclick = () => close();
    });
  }

  // ---------- טפסים ----------
  function clientForm(id) {
    const c = id ? { ...S.get('gan_clients', id) } : { kind: 'once', children: [], custom_prices: [], absence_policy: 'full' };
    const kids = (c.children || []).length ? c.children : [];
    const cp = c.custom_prices || [];
    openSheet(`<h2>${id ? 'עריכת לקוח' : 'לקוח חדש'}</h2><form>
      <label class="f"><span>שם (משפחה / הורה)</span><input name="name" required value="${esc(c.name || '')}"></label>
      <div class="inline"><label class="f"><span>טלפון</span><input name="phone" inputmode="tel" value="${esc(c.phone || '')}"></label>
        <label class="f"><span>מייל</span><input name="email" type="email" value="${esc(c.email || '')}"></label></div>
      <label class="f"><span>כתובת</span><input name="address" value="${esc(c.address || '')}"></label>
      <span class="hint" style="display:block">סוג לקוח</span>
      <div class="seg" id="kindSeg">${Object.entries(KIND).map(([k, l]) => `<button type="button" data-k="${k}" class="${c.kind === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <input type="hidden" name="kind" value="${esc(c.kind || 'once')}">
      <div id="monthlyBox">
        <label class="f"><span>מחיר חודשי קבוע (₪)</span><input name="monthly_amount" inputmode="decimal" value="${esc(c.monthly_amount ?? '')}"></label>
        <label class="f"><span>מתי מחייבים כל חודש</span><select name="billing_cycle">
          <option value="hebrew" ${isHebCycle(c) ? 'selected' : ''}>לפי חודש עברי (בראש חודש)</option>
          <option value="greg" ${!isHebCycle(c) ? 'selected' : ''}>לפי חודש לועזי (ב-1 לחודש)</option></select></label>
        <label class="f"><span>כשלא מגיעים כמה ימים</span><select name="absence_policy">
          <option value="full" ${c.absence_policy !== 'deduct' ? 'selected' : ''}>משלמים מחיר מלא</option>
          <option value="deduct" ${c.absence_policy === 'deduct' ? 'selected' : ''}>מנכים לפי ימים</option></select></label>
        <label class="f" id="deductBox"><span>הנחה לכל יום היעדרות (₪)</span><input name="absence_deduct" inputmode="decimal" value="${esc(c.absence_deduct ?? '')}"></label>
      </div>
      <h3>ילדים</h3><div id="kids"></div><button type="button" class="btn secondary small" id="addKid">+ ילד</button>
      <h3>מחירים אישיים ללקוח הזה</h3><p class="hint">אם ללקוח יש מחיר שונה מהמחירון. ריק = לפי המחירון.</p>
      <div id="cps"></div><button type="button" class="btn secondary small" id="addCp">+ מחיר אישי</button>
      <label class="f" style="margin-top:14px"><span>הערות</span><textarea name="notes">${esc(c.notes || '')}</textarea></label>
      <div class="actions"><button class="btn" type="submit">שמירה</button>${id ? '<button type="button" class="btn danger" id="del">מחיקה</button>' : ''}</div></form>`,
      (el, close) => {
        const form = $('form', el);
        const kindIn = $('[name=kind]', el);
        const upd = () => { $('#monthlyBox', el).style.display = kindIn.value === 'monthly' ? '' : 'none'; $('#deductBox', el).style.display = $('[name=absence_policy]', el).value === 'deduct' ? '' : 'none'; };
        $$('#kindSeg button', el).forEach(b => b.onclick = () => { $$('#kindSeg button', el).forEach(x => x.classList.remove('on')); b.classList.add('on'); kindIn.value = b.dataset.k; upd(); });
        $('[name=absence_policy]', el).onchange = upd; upd();
        const collect = sel => $$(sel + ' .child-box', el).map(b => { const o = {}; $$('[data-f]', b).forEach(i => o[i.dataset.f] = i.value.trim()); return o; });
        const kidHtml = (k = {}) => { const mode = k.mode || (k.name ? 'none' : 'fixed'); const days = kidDays(k); const len = k.length === 'long' ? 'long' : 'short';
          return `<div class="child-box"><input type="hidden" data-f="id" value="${esc(k.id || '')}">
          <div class="inline"><label class="f"><span>שם הילד/ה</span><input data-f="name" value="${esc(k.name || '')}"></label>
          <label class="f"><span>תאריך לידה</span><input data-f="birth" type="date" value="${esc(k.birth || '')}"></label></div>
          <div class="kid-gan">
            <div class="inline"><label class="f"><span>בגן</span><select data-f="mode">${Object.entries(GAN_MODES).map(([m, l]) => `<option value="${m}" ${mode === m ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
              <label class="f kd-len"><span>אורך היום</span><select data-f="length">${Object.entries(LEN).map(([m, l]) => `<option value="${m}" ${len === m ? 'selected' : ''}>יום ${l}</option>`).join('')}</select></label></div>
            <div class="kd-days"><span class="kd-lbl">ימים בשבוע</span><div class="daypills">${DAY_LET.map((l, i) => i >= ganDays() && !days.includes(i) ? '' : `<button type="button" class="dpill ${days.includes(i) ? 'on' : ''}" data-wd="${i}">${l}</button>`).join('')}</div>
              <input type="hidden" data-f="days" value="${esc(days.join(','))}"></div>
            <div class="kd-price"><label class="f"><span>מחיר חודשי (₪)</span><input data-f="price" inputmode="decimal" value="${esc(k.price ?? '')}"></label>
              <input type="hidden" data-f="price_manual" value="${k.price_manual ? '1' : ''}"><div class="hint kd-hint"></div></div>
          </div>
          <label class="f"><span>⚠️ אלרגיות</span><input data-f="allergies" value="${esc(k.allergies || '')}"></label>
          <label class="f"><span>🩺 בריאות / תרופות</span><input data-f="medical" value="${esc(k.medical || '')}"></label>
          <label class="f"><span>הערות</span><input data-f="notes" value="${esc(k.notes || '')}"></label>
          <button type="button" class="btn danger small" data-rm style="margin-bottom:10px">הסרה</button></div>`; };
        const syncMonthly = () => {
          const sum = collect('#kids').filter(k => k.name && k.mode === 'fixed').reduce((s, k) => s + num(k.price), 0);
          const h = $('#autoMonthly', el);
          if (sum > 0) {
            kindIn.value = 'monthly'; $$('#kindSeg button', el).forEach(x => x.classList.toggle('on', x.dataset.k === 'monthly'));
            $('[name=monthly_amount]', el).value = sum; upd();
            h.textContent = `🧸 מחושב אוטומטית: סכום המחירים של הילדים הקבועים בגן (${money(sum)})`; h.style.display = '';
          } else h.style.display = 'none';
        };
        const wireKid = box => {
          const $b = s => $(s, box); const price = $b('[data-f=price]'), manual = $b('[data-f=price_manual]');
          const refresh = () => {
            const mode = $b('[data-f=mode]').value; const n = $b('[data-f=days]').value.split(',').filter(Boolean).length; const len = $b('[data-f=length]').value;
            $b('.kd-days').style.display = mode === 'fixed' ? '' : 'none'; $b('.kd-price').style.display = mode === 'fixed' ? '' : 'none';
            $b('.kd-len').style.visibility = mode === 'none' ? 'hidden' : '';
            const r = rateFor(n, len);
            if (mode === 'fixed' && !manual.value) price.value = r || '';
            $b('.kd-hint').textContent = !n ? 'בוחרים את הימים שהילד/ה מגיע/ה' : r ? `לפי הטבלה (${n} ${n === 1 ? 'יום' : 'ימים'}, ${LEN[len]}): ${money(r)}${manual.value && num(price.value) !== r ? ' · הוזן מחיר אחר' : ''}` : 'אין מחיר בטבלה – ממלאים ב"מחירון ושעות הגן"';
            syncMonthly();
          };
          $$('[data-wd]', box).forEach(b => b.onclick = () => { b.classList.toggle('on'); $b('[data-f=days]').value = $$('[data-wd].on', box).map(x => x.dataset.wd).join(','); refresh(); });
          $b('[data-f=mode]').onchange = refresh; $b('[data-f=length]').onchange = refresh;
          price.oninput = () => { manual.value = price.value.trim() ? '1' : ''; refresh(); };
          refresh();
        };
        const addKid = k => { const d = document.createElement('div'); d.innerHTML = kidHtml(k); const box = d.firstElementChild; $('[data-rm]', box).onclick = () => { box.remove(); syncMonthly(); }; $('#kids', el).appendChild(box); wireKid(box); };
        $('#monthlyBox', el).insertAdjacentHTML('afterbegin', '<p class="hint" id="autoMonthly" style="display:none"></p>');
        kids.forEach(addKid); $('#addKid', el).onclick = () => addKid();
        const prices = S.all('gan_prices');
        const cpHtml = (p = {}) => `<div class="child-box"><label class="f"><span>שירות</span><input data-f="name" list="priceNames" value="${esc(p.name || '')}"></label>
          <div class="inline"><label class="f"><span>מחיר (₪)</span><input data-f="amount" inputmode="decimal" value="${esc(p.amount ?? '')}"></label>
          <label class="f"><span>יחידה</span><select data-f="unit">${Object.entries(UNITS).map(([k, l]) => `<option value="${k}" ${p.unit === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
          <button type="button" class="btn danger small" data-rm style="margin-bottom:10px">הסרה</button></div>`;
        const addCp = p => { const d = document.createElement('div'); d.innerHTML = cpHtml(p); const box = d.firstElementChild; $('[data-rm]', box).onclick = () => box.remove(); $('#cps', el).appendChild(box); };
        $('#cps', el).insertAdjacentHTML('beforebegin', `<datalist id="priceNames">${prices.map(p => `<option value="${esc(p.name)}">`).join('')}</datalist>`);
        cp.forEach(addCp); $('#addCp', el).onclick = () => addCp();
        form.onsubmit = e => {
          e.preventDefault(); const f = formData(form);
          const orig = {}; (c.children || []).forEach(k => { if (k.id) orig[k.id] = k; });
          const children = collect('#kids').filter(k => k.name).map(k => {
            const o = { ...(orig[k.id] || {}), ...k, id: k.id || S.uuid(), price_manual: !!k.price_manual };
            o.price = o.mode === 'fixed' && k.price !== '' ? num(k.price) : null;
            if (o.mode !== 'fixed') o.days = '';
            return o;
          });
          const row = { ...c, ...f, monthly_amount: f.monthly_amount ? num(f.monthly_amount) : null, absence_deduct: f.absence_deduct ? num(f.absence_deduct) : null,
            children, custom_prices: collect('#cps').filter(p => p.name).map(p => ({ ...p, amount: num(p.amount) })) };
          const fixedSum = children.filter(k => k.mode === 'fixed').reduce((s, k) => s + num(k.price), 0);
          if (fixedSum > 0) { row.kind = 'monthly'; row.monthly_amount = fixedSum; }
          const saved = S.put('gan_clients', row);
          close(() => { toast('הלקוח נשמר ✓'); if (!id) go('#/client/' + saved.id); });
        };
        if (id) $('#del', el).onclick = () => close(() => confirmSheet(`למחוק את ${c.name}?`, 'מחיקה', () => { S.remove('gan_clients', id); go('#/clients'); toast('נמחק'); }));
      });
  }

  function priceFor(client, priceItem) {
    if (!priceItem) return null;
    const own = (client?.custom_prices || []).find(p => p.name === priceItem.name);
    return own ? num(own.amount) : num(priceItem.amount);
  }

  function chargeForm({ client_id, id, prefill, jobId } = {}) {
    const ch = id ? { ...S.get('gan_charges', id) } : { client_id, date: todayISO(), ...(prefill || {}) };
    const prices = S.all('gan_prices').sort((a, b) => a.name.localeCompare(b.name, 'he'));
    openSheet(`<h2>${id ? 'עריכת חיוב' : 'חיוב חדש'}</h2><form>
      <label class="f"><span>לקוח</span><select name="client_id" required>${clientOptions(ch.client_id)}</select></label>
      ${!id ? `<label class="f"><span>לפי המחירון (לא חובה)</span><select name="price"><option value="">—</option>${prices.map(p => `<option value="${p.id}">${esc(p.name)} · ${money(p.amount)} ${UNITS[p.unit] || ''}</option>`).join('')}</select></label>
      <label class="f" id="qtyBox" style="display:none"><span id="qtyLabel">כמות</span><input name="qty" inputmode="decimal" value="1"></label>
      <label class="f" id="kidsBox" style="display:none"><span>מספר ילדים</span><input name="kids" inputmode="numeric" value="1"></label>` : ''}
      <label class="f"><span>תיאור</span><input name="description" required value="${esc(ch.description || '')}"></label>
      <div class="inline"><label class="f"><span>סכום (₪)</span><input name="amount" inputmode="decimal" required value="${esc(ch.amount ?? '')}"></label>
        <label class="f"><span>תאריך</span><input name="date" type="date" required value="${esc(ch.date)}"></label></div>
      <div class="actions"><button class="btn" type="submit">שמירה</button>${id ? '<button type="button" class="btn danger" id="del">מחיקה</button>' : ''}</div></form>`,
      (el, close) => {
        const form = $('form', el);
        const calc = () => {
          const pid = $('[name=price]', el)?.value; if (!pid) { $('#qtyBox', el) && ($('#qtyBox', el).style.display = 'none', $('#kidsBox', el).style.display = 'none'); return; }
          const p = S.get('gan_prices', pid); const cl = S.get('gan_clients', $('[name=client_id]', el).value);
          const unitLbl = { hour: 'מספר שעות', day: 'מספר ימים', month: 'מספר חודשים', job: 'כמות' }[p.unit] || 'כמות';
          $('#qtyBox', el).style.display = ''; $('#qtyLabel', el).textContent = unitLbl;
          $('#kidsBox', el).style.display = p.per_child ? '' : 'none';
          if (p.per_child && cl && !$('[name=kids]', el).dataset.touched) $('[name=kids]', el).value = Math.max(1, (cl.children || []).length);
          const qty = num($('[name=qty]', el).value) || 0; const kids = p.per_child ? (num($('[name=kids]', el).value) || 1) : 1;
          $('[name=amount]', el).value = Math.round(priceFor(cl, p) * qty * kids * 100) / 100;
          $('[name=description]', el).value = `${p.name}${qty !== 1 ? ` × ${qty}` : ''}${p.per_child && kids > 1 ? ` × ${kids} ילדים` : ''}`;
        };
        if (!id) {
          $('[name=price]', el).onchange = calc; $('[name=qty]', el).oninput = calc; $('[name=client_id]', el).onchange = calc;
          $('[name=kids]', el).oninput = e => { e.target.dataset.touched = 1; calc(); };
        }
        form.onsubmit = e => {
          e.preventDefault(); const f = formData(form);
          const saved = S.put('gan_charges', { id: ch.id, client_id: f.client_id, description: f.description, amount: num(f.amount), date: f.date, month_key: ch.month_key || null });
          if (jobId) S.put('gan_jobs', { ...S.get('gan_jobs', jobId), charge_id: saved.id });
          close(() => toast('החיוב נשמר ✓'));
        };
        if (id) $('#del', el).onclick = () => close(() => confirmSheet('למחוק את החיוב?', 'מחיקה', () => { S.remove('gan_charges', id); toast('נמחק'); }));
      });
  }

  function paymentForm({ client_id, id } = {}) {
    const p = id ? { ...S.get('gan_payments', id) } : { client_id, date: todayISO(), method: 'cash' };
    if (!id && client_id) { const b = balance(client_id); if (b > 0) p.amount = Math.round(b * 100) / 100; }
    openSheet(`<h2>${id ? 'עריכת תשלום' : 'תשלום שהתקבל'}</h2><form>
      <label class="f"><span>לקוח</span><select name="client_id" required>${clientOptions(p.client_id)}</select></label>
      <div class="hint" id="balHint"></div>
      <div class="inline"><label class="f"><span>סכום (₪)</span><input name="amount" inputmode="decimal" required value="${esc(p.amount ?? '')}"></label>
        <label class="f"><span>תאריך</span><input name="date" type="date" required value="${esc(p.date)}"></label></div>
      <span class="hint" style="display:block">אמצעי תשלום</span>
      <div class="seg" id="mSeg">${Object.entries(METHODS).map(([k, l]) => `<button type="button" data-k="${k}" class="${p.method === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <input type="hidden" name="method" value="${esc(p.method)}">
      <label class="f"><span>הערות</span><input name="notes" value="${esc(p.notes || '')}"></label>
      <div class="actions"><button class="btn" type="submit">${id ? 'שמירה' : 'שמירה והפקת קבלה'}</button>${id ? '<button type="button" class="btn danger" id="del">מחיקה</button>' : ''}</div></form>`,
      (el, close) => {
        const form = $('form', el);
        const hint = () => { const cid = $('[name=client_id]', el).value; const b = cid ? balance(cid) : 0; $('#balHint', el).textContent = cid ? (b > 0 ? `חוב פתוח: ${money(b)}` : 'אין חוב פתוח') : '';
          if (!id && cid && !$('[name=amount]', el).dataset.touched && b > 0) $('[name=amount]', el).value = Math.round(b * 100) / 100; };
        $('[name=client_id]', el).onchange = hint; $('[name=amount]', el).oninput = e => e.target.dataset.touched = 1; hint();
        $$('#mSeg button', el).forEach(b => b.onclick = () => { $$('#mSeg button', el).forEach(x => x.classList.remove('on')); b.classList.add('on'); $('[name=method]', el).value = b.dataset.k; });
        form.onsubmit = e => {
          e.preventDefault(); const f = formData(form);
          const saved = S.put('gan_payments', { ...p, ...f, amount: num(f.amount), receipt_done: p.receipt_done || false });
          close(() => id ? toast('נשמר ✓') : receiptSheet(saved.id));
        };
        if (id) $('#del', el).onclick = () => close(() => confirmSheet('למחוק את התשלום?', 'מחיקה', () => { S.remove('gan_payments', id); toast('נמחק'); }));
      });
  }

  function receiptText(p) {
    const c = S.get('gan_clients', p.client_id) || {};
    return [`לקוח: ${c.name || ''}`, c.phone ? `טלפון: ${c.phone}` : '', c.email ? `מייל: ${c.email}` : '', `סכום: ${num(p.amount)}`, `אמצעי תשלום: ${METHODS[p.method] || ''}`, `תאריך: ${fmtDate(p.date)}`, p.notes ? `הערות: ${p.notes}` : ''].filter(Boolean).join('\n');
  }
  function receiptSheet(id) {
    const p = S.get('gan_payments', id); if (!p) return; const c = S.get('gan_clients', p.client_id);
    openSheet(`<h2>💰 ${money(p.amount)} מ${esc(c?.name || '')}</h2>
      <div class="card"><div class="kv"><span>תאריך</span><span>${fmtDate(p.date)}</span></div><div class="kv"><span>אמצעי</span><span>${esc(METHODS[p.method] || '')}</span></div>
        <div class="kv"><span>קבלה</span><span>${p.receipt_done ? `<span class="badge mint">הופקה ${esc(p.receipt_no || '')}</span>` : '<span class="badge sun">עדיין לא</span>'}</span></div></div>
      ${p.receipt_done ? '' : `<h3>הפקת קבלה בחשבונית ירוקה</h3>
      <p class="hint">1. לוחצים על הכפתור: הפרטים מועתקים וחשבונית ירוקה נפתחת.<br>2. מפיקים שם קבלה.<br>3. חוזרים לכאן ורושמים את מספר הקבלה.</p>
      <button class="btn block" data-gi style="background:#2fae66">🟢 העתק פרטים ופתח חשבונית ירוקה</button>
      <label class="f" style="margin-top:12px"><span>מספר הקבלה שהופקה</span><input name="rno" inputmode="numeric"></label>
      <button class="btn secondary block" data-done>✓ סמן שהקבלה הופקה</button>`}
      <div class="actions"><button class="btn wa" data-thanks>📱 שליחת תודה</button><button class="btn secondary" data-edit>✏️ עריכה</button></div>`,
      (el, close) => {
        const gi = $('[data-gi]', el);
        if (gi) gi.onclick = async () => { try { await navigator.clipboard.writeText(receiptText(p)); toast('הפרטים הועתקו'); } catch {} window.open(GAN_CONFIG.greenInvoiceUrl, '_blank'); };
        const done = $('[data-done]', el);
        if (done) done.onclick = () => { S.put('gan_payments', { ...p, receipt_done: true, receipt_no: $('[name=rno]', el).value.trim() || null }); close(() => { toast('הקבלה סומנה ✓'); receiptSheet(id); }); };
        $('[data-thanks]', el).onclick = () => { const cur = S.get('gan_payments', id); close(() => compose({ client: c, key: 'thanks', vars: { 'סכום': money(cur.amount), 'קבלה': cur.receipt_no ? `מספר קבלה: ${cur.receipt_no}` : '' } })); };
        $('[data-edit]', el).onclick = () => close(() => paymentForm({ id }));
      });
  }

  function monthlyBilling(mk, cycle) {
    const all = clients().filter(c => c.kind === 'monthly');
    const nHeb = all.filter(isHebCycle).length, nGreg = all.length - nHeb;
    cycle = cycle || (mk ? 'greg' : (nHeb || !nGreg ? 'hebrew' : 'greg'));
    const heb = cycle === 'hebrew';
    if (heb) mk = mk && /^\d{4}-\d\d-\d\d$/.test(mk) ? hebStart(mk) : hebStart(todayISO()); else mk = (mk || monthKey()).slice(0, 7);
    const key = heb ? hebKey(mk) : mk; const label = heb ? hebName(mk) : monthName(mk);
    const list = all.filter(c => heb ? isHebCycle(c) : !isHebCycle(c));
    const existing = new Set(charges().filter(x => x.month_key === key).map(x => x.client_id));
    const isAv = heb ? hparts(mk).m === 'Av' : /-0[78]$/.test(mk);
    openSheet(`<h2>🗓️ חיוב חודשי</h2>
      <div class="seg" id="cycSeg"><button type="button" data-c="hebrew" class="${heb ? 'on' : ''}">🌙 חודש עברי (${nHeb})</button><button type="button" data-c="greg" class="${heb ? '' : 'on'}">📅 חודש לועזי (${nGreg})</button></div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px"><button type="button" class="btn secondary small" data-mv="-1">→</button>
        <b style="flex:1;text-align:center">${esc(label)}${heb ? `<div class="sub" style="font-weight:400">ראש חודש: ${fmtDate(mk)}</div>` : ''}</b>
        <button type="button" class="btn secondary small" data-mv="1">←</button></div>
      <div class="card" style="background:var(--sun-soft)${isAv ? '' : ';display:none'}" id="avNote">📝 <b>חישוב יחסי לחודש האחרון (אב)</b> – עוד לא הוגדר, צריך לעדכן את שיטת החישוב. בינתיים אפשר לשנות כאן את הסכום ידנית.</div>
      ${list.length ? `<p class="hint">מסמנים את הלקוחות לחיוב. אפשר לשנות סכום ולהזין ימי היעדרות.</p><form>${list.map(c => {
        const done = existing.has(c.id); const fk = fixedKids(c); const fs = fixedSum(c);
        return `<div class="card" data-cid="${c.id}"><label class="check" style="margin-bottom:${fk.length ? 2 : 12}px"><input type="checkbox" ${done ? 'disabled' : 'checked'} data-on> <b>${esc(c.name)}</b> ${done ? '<span class="badge mint">כבר חויב</span>' : ''}</label>
          ${fk.length ? `<div class="hint bill-break">${fk.map(k => `${esc(k.name)} – ${kidDays(k).length} ${kidDays(k).length === 1 ? 'יום' : 'ימים'} ${LEN[k.length] || LEN.short} ${money(kidPrice(k))}`).join(' · ')}</div>` : ''}
          ${done ? '' : `<div class="inline"><label class="f"><span>סכום חודשי</span><input data-amt inputmode="decimal" value="${esc(fs > 0 ? fs : (c.monthly_amount ?? ''))}"></label>
          ${c.absence_policy === 'deduct' ? `<label class="f"><span>ימי היעדרות (−${money(c.absence_deduct)})</span><input data-abs inputmode="numeric" value="0"></label>` : ''}</div>`}</div>`; }).join('')}
        <div class="actions"><button class="btn" type="submit">יצירת חיובים</button></div></form>`
        : `<div class="empty">אין לקוחות קבועים שמחויבים לפי חודש ${heb ? 'עברי' : 'לועזי'}.<br><span class="sub">את סוג החודש בוחרים בכרטיס המשפחה ← עריכה.</span></div>`}`,
      (el, close) => {
        $$('#cycSeg button', el).forEach(b => b.onclick = () => close(() => monthlyBilling(undefined, b.dataset.c)));
        $$('[data-mv]', el).forEach(b => b.onclick = () => { const f = +b.dataset.mv > 0;
          const nx = heb ? (f ? hebNext(mk) : hebPrev(mk)) : shiftMonth(mk, f ? 1 : -1); close(() => monthlyBilling(nx, cycle)); });
        const form = $('form', el); if (!form) return;
        form.onsubmit = e => {
          e.preventDefault(); let n = 0;
          $$('[data-cid]', el).forEach(box => {
            const on = $('[data-on]', box); if (!on.checked || on.disabled) return;
            const c = S.get('gan_clients', box.dataset.cid); let amt = num($('[data-amt]', box).value);
            const abs = $('[data-abs]', box) ? num($('[data-abs]', box).value) : 0;
            if (abs > 0) amt -= abs * num(c.absence_deduct);
            if (amt <= 0) return;
            S.put('gan_charges', { client_id: c.id, date: heb ? mk : mk + '-01', month_key: key, amount: Math.round(amt * 100) / 100,
              description: `חיוב חודשי – ${label}${abs > 0 ? ` (${abs} ימי היעדרות)` : ''}` });
            n++;
          });
          close(() => toast(n ? `נוצרו ${n} חיובים ✓` : 'לא נוצרו חיובים'));
        };
      });
  }

  function monthlySummary(clientId) {
    const c = S.get('gan_clients', clientId); let mk = monthKey();
    const build = () => {
      const ch = charges().filter(x => x.client_id === clientId && monthKey(x.date) === mk);
      const pay = payments().filter(x => x.client_id === clientId && monthKey(x.date) === mk);
      const lines = [...ch.map(x => `• ${x.description || 'חיוב'} – ${money(x.amount)}`), ...pay.map(x => `• שולם ${fmtDate(x.date)} – ${money(x.amount)}`)];
      return { 'חודש': monthName(mk), 'פירוט': lines.join('\n') || 'אין תנועות בחודש הזה', 'יתרה': money(Math.max(0, balance(clientId))) };
    };
    openSheet(`<h2>📊 סיכום חודשי</h2><label class="f"><span>חודש</span><input type="month" name="m" value="${mk}"></label>
      <button class="btn block" data-go2>המשך לשליחה</button>`, (el, close) => {
      $('[data-go2]', el).onclick = () => { mk = $('[name=m]', el).value || mk; close(() => compose({ client: c, key: 'monthly', vars: build(), subject: `סיכום חודש ${monthName(mk)} – ${biz().name}` })); };
    });
  }

  // ---------- מסמכים ----------
  const token = () => { const a = new Uint8Array(18); crypto.getRandomValues(a); return Array.from(a, b => 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 56]).join(''); };
  const docUrl = d => new URL('view.html?t=' + d.share_token, location.href).href;

  function docForm({ client_id, kind = 'terms' } = {}) {
    const tpls = docTpl();
    openSheet(`<h2>מסמך חדש</h2><form>
      <span class="hint" style="display:block">סוג המסמך</span>
      <div class="seg" id="dSeg" style="flex-wrap:wrap">${Object.entries(DOC_KINDS).map(([k, l]) => `<button type="button" data-k="${k}" class="${kind === k ? 'on' : ''}">${DOC_ICON[k]} ${l}</button>`).join('')}</div>
      <label class="f"><span>לקוח</span><select name="client_id" required>${clientOptions(client_id)}</select></label>
      <label class="f" id="detailsBox"><span>פרטי השירות (יופיע במקום {פרטים})</span><input name="details" placeholder="למשל: א׳–ה׳ 8:00–13:00"></label>
      <label class="f"><span>כותרת</span><input name="title"></label>
      <div id="items" style="display:none"><h3>פריטים בהצעה</h3><div id="itemRows"></div>
        <button type="button" class="btn secondary small" id="addItem">+ פריט</button><div class="kv" style="margin-top:10px"><b>סה״כ</b><b id="total">0 ₪</b></div></div>
      <label class="f" style="margin-top:12px"><span>תוכן (אפשר לערוך)</span><textarea class="tall" name="body"></textarea></label>
      <p class="hint">את טקסט הבסיס משנים ב: עוד ← תבניות מסמכים.</p>
      <div class="actions"><button class="btn" type="submit">יצירה ושליחה</button></div></form>`,
      (el, close) => {
        const form = $('form', el); let k = kind;
        const vars = () => ({ ...baseVars(S.get('gan_clients', $('[name=client_id]', el).value)), 'פרטים': $('[name=details]', el).value });
        const refresh = () => {
          $('[name=title]', el).value = tpls[k].title; $('[name=body]', el).value = fill(tpls[k].text, vars());
          $('#items', el).style.display = k === 'quote' ? '' : 'none';
          $('#detailsBox', el).style.display = k === 'agreement' ? '' : 'none';
          if (k === 'quote' && !$('#itemRows', el).children.length) addItem();
        };
        const itemHtml = (it = {}) => `<div class="child-box"><label class="f"><span>תיאור</span><input data-f="desc" list="pList" value="${esc(it.desc || '')}"></label>
          <div class="inline"><label class="f"><span>כמות</span><input data-f="qty" inputmode="decimal" value="${esc(it.qty ?? 1)}"></label>
          <label class="f"><span>מחיר ליחידה</span><input data-f="price" inputmode="decimal" value="${esc(it.price ?? '')}"></label></div>
          <button type="button" class="btn danger small" data-rm style="margin-bottom:10px">הסרה</button></div>`;
        const prices = S.all('gan_prices');
        $('#items', el).insertAdjacentHTML('afterbegin', `<datalist id="pList">${prices.map(p => `<option value="${esc(p.name)}">`).join('')}</datalist>`);
        const items = () => $$('#itemRows .child-box', el).map(b => { const o = {}; $$('[data-f]', b).forEach(i => o[i.dataset.f] = i.value.trim()); return { desc: o.desc, qty: num(o.qty) || 1, price: num(o.price) }; }).filter(i => i.desc);
        const total = () => { const t = items().reduce((s, i) => s + i.qty * i.price, 0); $('#total', el).textContent = money(t); return t; };
        function addItem(it) {
          const d = document.createElement('div'); d.innerHTML = itemHtml(it); const box = d.firstElementChild;
          $('[data-rm]', box).onclick = () => { box.remove(); total(); };
          $$('input', box).forEach(i => i.oninput = () => {
            if (i.dataset.f === 'desc') { const p = prices.find(x => x.name === i.value); const pr = $('[data-f=price]', box);
              if (p && !pr.value) pr.value = priceFor(S.get('gan_clients', $('[name=client_id]', el).value), p); }
            total(); });
          $('#itemRows', el).appendChild(box);
        }
        $('#addItem', el).onclick = () => addItem();
        $$('#dSeg button', el).forEach(b => b.onclick = () => { $$('#dSeg button', el).forEach(x => x.classList.remove('on')); b.classList.add('on'); k = b.dataset.k; refresh(); });
        $('[name=client_id]', el).onchange = refresh; $('[name=details]', el).oninput = () => { $('[name=body]', el).value = fill(tpls[k].text, vars()); };
        refresh();
        form.onsubmit = e => {
          e.preventDefault(); const f = formData(form);
          const row = { client_id: f.client_id, kind: k, title: f.title, body: f.body, share_token: token(), created_at: new Date().toISOString() };
          if (k === 'quote') { row.items = items(); row.total = total(); row.body = f.body + (tpls.quote.footer ? '\n\n---\n\n' + fill(tpls.quote.footer, vars()) : ''); }
          const saved = S.put('gan_docs', row);
          close(() => { toast('המסמך נוצר ✓'); docActions(saved.id); });
        };
      });
  }

  function docActions(id) {
    const d = S.get('gan_docs', id); if (!d) return; const c = S.get('gan_clients', d.client_id);
    const url = docUrl(d); const pending = S.status().pending > 0;
    const fd = d.form_data;
    openSheet(`<h2>${DOC_ICON[d.kind] || '📄'} ${esc(d.title || DOC_KINDS[d.kind])}</h2>
      <div class="card"><div class="kv"><span>לקוח</span><span>${esc(c?.name || '')}</span></div><div class="kv"><span>נוצר</span><span>${fmtDate((d.created_at || '').slice(0, 10))}</span></div>
        ${d.total ? `<div class="kv"><span>סה״כ</span><b>${money(d.total)}</b></div>` : ''}
        ${d.kind === 'child_form' ? `<div class="kv"><span>סטטוס</span><span>${d.form_received_at ? '<span class="badge mint">ההורים מילאו ✓ – הפרטים נכנסו לכרטיס</span>' : '<span class="badge sun">ממתין למילוי</span>'}</span></div>` : ''}</div>
      ${fd ? `<div class="card"><b>מה שמילאו:</b>${(fd.children || []).map(k => `<div class="sub">• ${esc(k.name)} ${k.allergies ? '· אלרגיות: ' + esc(k.allergies) : ''}</div>`).join('')}${fd.emergency ? `<div class="sub">חירום: ${esc(fd.emergency)}</div>` : ''}</div>` : ''}
      ${pending ? '<p class="hint">⏳ המסמך יהיה זמין בקישור אחרי הסנכרון (כשיש אינטרנט).</p>' : ''}
      <div class="actions"><button class="btn wa" data-wa>📱 שליחה בוואטסאפ</button><button class="btn mail" data-mail>✉️ במייל</button></div>
      <div class="actions"><a class="btn secondary" href="${esc(url)}" target="_blank">👁️ צפייה</a><a class="btn secondary" href="${esc(url)}&print=1" target="_blank">🖨️ PDF</a>
        <button class="btn secondary" data-copy>🔗 העתקת קישור</button></div>
      <div class="actions"><button class="btn danger" data-del>מחיקה</button></div>`,
      (el, close) => {
        const key = d.kind === 'child_form' ? 'child_form' : 'document';
        const vars = { 'קישור': url, 'מסמך': d.title || DOC_KINDS[d.kind] };
        const markSent = () => S.put('gan_docs', { ...S.get('gan_docs', id), sent_at: new Date().toISOString() });
        $('[data-wa]', el).onclick = () => close(() => { markSent(); compose({ client: c, key, vars, subject: `${vars['מסמך']} – ${biz().name}` }); });
        $('[data-mail]', el).onclick = () => close(() => { markSent(); compose({ client: c, key, vars, subject: `${vars['מסמך']} – ${biz().name}` }); });
        $('[data-copy]', el).onclick = async () => { await navigator.clipboard.writeText(url); toast('הקישור הועתק'); };
        $('[data-del]', el).onclick = () => close(() => confirmSheet('למחוק את המסמך? הקישור יפסיק לעבוד.', 'מחיקה', () => { S.remove('gan_docs', id); toast('נמחק'); }));
      });
  }

  // ---------- מחירון ----------
  function priceForm(id) {
    const p = id ? { ...S.get('gan_prices', id) } : { unit: 'hour', category: 'regular', per_child: false };
    openSheet(`<h2>${id ? 'עריכת מחיר' : 'מחיר חדש'}</h2><form>
      <label class="f"><span>שם השירות</span><input name="name" required value="${esc(p.name || '')}" placeholder="למשל: שמרטפות ערב"></label>
      <div class="inline"><label class="f"><span>מחיר (₪)</span><input name="amount" inputmode="decimal" required value="${esc(p.amount ?? '')}"></label>
        <label class="f"><span>יחידה</span><select name="unit">${Object.entries(UNITS).map(([k, l]) => `<option value="${k}" ${p.unit === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <label class="f"><span>קטגוריה</span><select name="category">${Object.entries(CATS).map(([k, l]) => `<option value="${k}" ${p.category === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="check"><input type="checkbox" name="per_child" ${p.per_child ? 'checked' : ''}> המחיר הוא לכל ילד</label>
      <label class="f"><span>טווח גילאים (לא חובה)</span><input name="age_label" value="${esc(p.age_label || '')}" placeholder="למשל: 0–1"></label>
      <label class="f"><span>מיקום ברשימה</span><input name="sort" inputmode="numeric" value="${esc(p.sort ?? 0)}"></label>
      <div class="actions"><button class="btn" type="submit">שמירה</button>${id ? '<button type="button" class="btn danger" id="del">מחיקה</button>' : ''}</div></form>`,
      (el, close) => {
        const form = $('form', el);
        form.onsubmit = e => { e.preventDefault(); const f = formData(form);
          S.put('gan_prices', { ...p, ...f, amount: num(f.amount), sort: num(f.sort), per_child: !!form.per_child.checked }); close(() => toast('נשמר ✓')); };
        if (id) $('#del', el).onclick = () => close(() => confirmSheet('למחוק את המחיר?', 'מחיקה', () => { S.remove('gan_prices', id); toast('נמחק'); }));
      });
  }

  async function priceListImage() {
    const list = S.all('gan_prices').sort((a, b) => (a.sort || 0) - (b.sort || 0) || a.name.localeCompare(b.name, 'he'));
    if (!list.length) { toast('המחירון ריק – הוסיפו מחירים קודם'); go('#/prices'); return null; }
    const groups = Object.keys(CATS).map(k => ({ k, items: list.filter(p => (p.category || 'regular') === k) })).filter(g => g.items.length);
    const W = 1080, rowH = 74; const H = 420 + groups.length * 90 + list.length * rowH + 160;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d');
    x.fillStyle = '#fff8f1'; x.fillRect(0, 0, W, H);
    x.fillStyle = '#dff2ec'; x.beginPath(); x.arc(W - 60, 40, 220, 0, 7); x.fill();
    x.fillStyle = '#fde6e1'; x.beginPath(); x.arc(40, H - 30, 200, 0, 7); x.fill();
    x.fillStyle = '#fdf3d2'; x.beginPath(); x.arc(120, 160, 70, 0, 7); x.fill();
    const logo = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = 'icons/icon-512.png'; });
    if (logo) x.drawImage(logo, W / 2 - 80, 50, 160, 160);
    x.direction = 'rtl'; x.textAlign = 'center'; x.fillStyle = '#3a3340';
    x.font = 'bold 58px Rubik, Arial'; x.fillText(biz().name, W / 2, 285);
    x.font = '36px Rubik, Arial'; x.fillStyle = '#8a8191'; x.fillText('מחירון 💛', W / 2, 340);
    let y = 420;
    groups.forEach(g => {
      x.textAlign = 'right'; x.fillStyle = '#5bb5a2'; x.font = 'bold 40px Rubik, Arial'; x.fillText(CATS[g.k], W - 90, y); y += 30;
      g.items.forEach(p => {
        y += rowH - 20;
        x.fillStyle = '#ffffff'; roundRect(x, 70, y - 48, W - 140, 64, 18); x.fill();
        x.textAlign = 'right'; x.fillStyle = '#3a3340'; x.font = '34px Rubik, Arial';
        const extra = [p.per_child ? 'לילד' : '', p.age_label ? 'גיל ' + p.age_label : ''].filter(Boolean).join(' · ');
        x.fillText(p.name + (extra ? ` (${extra})` : ''), W - 100, y - 6);
        x.textAlign = 'left'; x.font = 'bold 34px Rubik, Arial'; x.fillStyle = '#ef8f7f';
        x.fillText(`${money(p.amount)} ${UNITS[p.unit] || ''}`, 100, y - 6);
        y += 20;
      });
      y += 60;
    });
    x.textAlign = 'center'; x.fillStyle = '#8a8191'; x.font = '32px Rubik, Arial';
    const b = biz(); x.fillText([b.phone, b.email].filter(Boolean).join('  ·  '), W / 2, H - 70);
    return new Promise(r => cv.toBlob(r, 'image/png'));
  }
  function roundRect(x, l, t, w, h, r) { x.beginPath(); x.moveTo(l + r, t); x.arcTo(l + w, t, l + w, t + h, r); x.arcTo(l + w, t + h, l, t + h, r); x.arcTo(l, t + h, l, t, r); x.arcTo(l, t, l + w, t, r); x.closePath(); }
  async function sendPriceList() {
    const blob = await priceListImage(); if (!blob) return;
    const file = new File([blob], 'מחירון.png', { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    openSheet(`<h2>🖼️ המחירון</h2><img src="${url}" style="width:100%;border-radius:14px;box-shadow:var(--shadow)">
      <div class="actions"><button class="btn wa" data-share>📤 שיתוף (וואטסאפ / מייל)</button><a class="btn secondary" href="${url}" download="מחירון.png">⬇️ הורדה</a></div>
      <p class="hint">"שיתוף" פותח את תפריט השיתוף של הטלפון – בוחרים וואטסאפ ואת איש הקשר.</p>`,
      (el) => {
        $('[data-share]', el).onclick = async () => {
          const text = fill(msgTpl().pricelist.text, baseVars(null));
          if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], text }); } catch {} }
          else toast('השיתוף לא נתמך כאן – הורידו את התמונה');
        };
      });
  }

  // ---------- הגדרות ----------
  function businessForm() {
    const b = biz();
    openSheet(`<h2>🏠 פרטי העסק</h2><form>
      <label class="f"><span>שם העסק</span><input name="name" value="${esc(b.name)}"></label>
      <label class="f"><span>שם בעלת העסק (לברכה במסך הבית)</span><input name="owner" value="${esc(b.owner)}"></label>
      <div class="inline"><label class="f"><span>מספר עוסק</span><input name="osek" inputmode="numeric" value="${esc(b.osek)}"></label>
        <label class="f"><span>טלפון</span><input name="phone" inputmode="tel" value="${esc(b.phone)}"></label></div>
      <label class="f"><span>מייל</span><input name="email" type="email" value="${esc(b.email)}"></label>
      <label class="f"><span>כתובת</span><input name="address" value="${esc(b.address)}"></label>
      <label class="f"><span>חתימה בהודעות</span><input name="signature" value="${esc(b.signature)}"></label>
      <label class="f"><span>תקרת עוסק פטור לשנה (₪)</span><input name="ceiling" inputmode="numeric" value="${esc(b.ceiling)}"></label>
      <p class="hint">התקרה ל-2026 היא 122,833 ₪. כדאי לעדכן כל שנה.</p>
      <div class="actions"><button class="btn" type="submit">שמירה</button></div></form>`,
      (el, close) => { $('form', el).onsubmit = e => { e.preventDefault(); const f = formData($('form', el)); S.setSetting('business', { ...b, ...f, ceiling: num(f.ceiling) }); close(() => toast('נשמר ✓')); }; });
  }
  function templatesForm(kind) {
    const isMsg = kind === 'messages'; const tpls = isMsg ? msgTpl() : docTpl();
    const names = isMsg ? null : DOC_KINDS;
    openSheet(`<h2>${isMsg ? '💬 תבניות הודעה' : '📜 תבניות מסמכים'}</h2>
      <p class="hint">משתנים שמתמלאים לבד: {שם} {ילדים} {כתובת} {תאריך} {מחיר} {שם_עסק} {מספר_עוסק} {טלפון_עסק} {חתימה}${isMsg ? ' {סכום} {קבלה} {קישור} {מסמך} {חודש} {פירוט} {יתרה}' : ' {פרטים}'}</p>
      <form>${Object.entries(tpls).map(([k, t]) => `<div class="card"><label class="f"><span>שם</span><input data-k="${k}" data-f="title" value="${esc(t.title)}"></label>
        <label class="f"><span>${names ? names[k] : 'טקסט'}</span><textarea class="${isMsg ? '' : 'tall'}" data-k="${k}" data-f="text">${esc(t.text)}</textarea></label>
        ${k === 'quote' ? `<label class="f"><span>סיום הצעת מחיר</span><textarea data-k="${k}" data-f="footer">${esc(t.footer || '')}</textarea></label>` : ''}</div>`).join('')}
      <div class="actions"><button class="btn" type="submit">שמירה</button><button class="btn secondary" type="button" id="reset">שחזור ברירת מחדל</button></div></form>`,
      (el, close) => {
        $('form', el).onsubmit = e => { e.preventDefault(); const out = {};
          $$('[data-k]', el).forEach(i => { (out[i.dataset.k] = out[i.dataset.k] || {})[i.dataset.f] = i.value; });
          S.setSetting(kind, out); close(() => toast('נשמר ✓')); };
        $('#reset', el).onclick = () => close(() => confirmSheet('לשחזר את כל התבניות לברירת המחדל?', 'שחזור', () => { S.setSetting(kind, {}); toast('שוחזר'); }));
      });
  }
  function waPrefForm() {
    const cur = prefs().wa_app;
    openSheet(`<h2>📱 וואטסאפ ברירת מחדל</h2><div class="list">${[['ask', 'לשאול כל פעם'], ['regular', 'וואטסאפ רגיל'], ['business', 'וואטסאפ עסקי']].map(([k, l]) =>
      `<div class="row" data-k="${k}"><div class="main"><div class="title">${l}</div></div><div class="end">${cur === k ? '✓' : ''}</div></div>`).join('')}</div>`,
      (el, close) => $$('[data-k]', el).forEach(r => r.onclick = () => { S.setSetting('prefs', { ...prefs(), wa_app: r.dataset.k }); close(() => toast('נשמר ✓')); }));
  }
  async function membersForm() {
    if (!navigator.onLine) return toast('צריך אינטרנט בשביל זה');
    const { data, error } = await S.sb.from('gan_members').select('*').order('created_at');
    if (error) return toast('שגיאה: ' + error.message);
    openSheet(`<h2>👥 מי מורשה להיכנס</h2><p class="hint">רק כתובות המייל ברשימה יכולות לראות את הנתונים. כל אחד נרשם באפליקציה עם המייל שלו.</p>
      <div class="list">${data.map(m => `<div class="row"><div class="main"><div class="title">${esc(m.email)}</div></div><button class="btn danger small" data-rm="${esc(m.email)}">הסרה</button></div>`).join('')}</div>
      <form class="inline"><input name="email" type="email" placeholder="מייל להוספה" required><button class="btn" type="submit" style="flex:0 0 auto">הוספה</button></form>`,
      (el, close) => {
        $('form', el).onsubmit = async e => { e.preventDefault(); const email = $('[name=email]', el).value.trim().toLowerCase();
          const { error: er } = await S.sb.from('gan_members').insert({ email }); if (er) return toast('שגיאה: ' + er.message); close(() => { toast('נוסף ✓'); membersForm(); }); };
        $$('[data-rm]', el).forEach(b => b.onclick = () => close(() => confirmSheet(`להסיר את ${b.dataset.rm}?`, 'הסרה', async () => {
          const { error: er } = await S.sb.from('gan_members').delete().eq('email', b.dataset.rm); toast(er ? 'שגיאה: ' + er.message : 'הוסר'); })));
      });
  }

  let xlsxP = null;
  function loadXLSX() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return xlsxP = xlsxP || new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js'; s.onload = () => res(window.XLSX); s.onerror = () => { xlsxP = null; rej(new Error('צריך אינטרנט')); }; document.head.appendChild(s); });
  }
  function importForm() {
    openSheet(`<h2>📥 ייבוא לקוחות</h2>
      <p class="hint">בחשבונית ירוקה: לקוחות ← ייצוא לאקסל. אחר כך בוחרים כאן את הקובץ. עובד גם עם כל קובץ אקסל או CSV שיש בו עמודות של שם וטלפון.</p>
      <input type="file" accept=".xlsx,.xls,.csv" id="file"><div id="preview" style="margin-top:12px"></div>`,
      (el, close) => {
        $('#file', el).onchange = async e => {
          const f = e.target.files[0]; if (!f) return;
          let X; try { X = await loadXLSX(); } catch (er) { return toast(er.message); }
          const wb = X.read(await f.arrayBuffer()); const rows = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
          const hi = rows.findIndex(r => r.some(c => /שם|לקוח|name/i.test(String(c)))); if (hi < 0) return toast('לא נמצאה עמודת שם');
          const head = rows[hi].map(String);
          const col = re => head.findIndex(h => re.test(h));
          const ci = { name: col(/^(שם|שם לקוח|לקוח|name)/i), phone: col(/טלפון|נייד|פלאפון|phone|mobile/i), email: col(/מייל|דוא"?ל|email/i), address: col(/כתובת|address/i), city: col(/עיר|city/i) };
          if (ci.name < 0) ci.name = col(/שם/);
          const existing = new Set(clients().map(c => c.name.trim() + '|' + normPhone(c.phone)));
          const list = rows.slice(hi + 1).map(r => ({ name: String(r[ci.name] || '').trim(), phone: ci.phone >= 0 ? String(r[ci.phone] || '').trim() : '', email: ci.email >= 0 ? String(r[ci.email] || '').trim() : '',
            address: [ci.address >= 0 ? r[ci.address] : '', ci.city >= 0 ? r[ci.city] : ''].filter(Boolean).join(', ') })).filter(c => c.name && !existing.has(c.name + '|' + normPhone(c.phone)));
          $('#preview', el).innerHTML = `<div class="card">נמצאו <b>${list.length}</b> לקוחות חדשים${list.length ? ':<br>' + list.slice(0, 8).map(c => esc(c.name)).join(', ') + (list.length > 8 ? '…' : '') : ''}</div>
            ${list.length ? '<button class="btn block" id="doImport">ייבוא</button>' : ''}`;
          const b = $('#doImport', el); if (b) b.onclick = () => { list.forEach(c => S.put('gan_clients', { ...c, kind: 'once', children: [], custom_prices: [] })); close(() => { toast(`יובאו ${list.length} לקוחות ✓`); go('#/clients'); }); };
        };
      });
  }
  async function exportExcel() {
    let X; try { X = await loadXLSX(); } catch (er) { return toast(er.message); }
    X.writeFile(buildWorkbook(X), `ניהול-הגן-${todayISO()}.xlsx`);
    localStorage.setItem('gan_last_backup', Date.now());
  }
  async function annualExport(y) {
    let X; try { X = await loadXLSX(); } catch (er) { return toast(er.message); }
    const wb = X.utils.book_new();
    const add = (name, rows) => X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows.length ? rows : [{}]), name);
    const inY = r => (r.date || '').startsWith(y);
    const pay = payments().filter(inY).sort((a, b) => a.date.localeCompare(b.date)); const exp = expenses().filter(inY).sort((a, b) => a.date.localeCompare(b.date));
    const months = [...Array(12)].map((_, i) => `${y}-${String(i + 1).padStart(2, '0')}`).map(k => {
      const inc = pay.filter(p => monthKey(p.date) === k).reduce((s, p) => s + num(p.amount), 0); const ex = exp.filter(p => monthKey(p.date) === k).reduce((s, p) => s + num(p.amount), 0);
      return { 'חודש': monthName(k), 'הכנסות': inc, 'הוצאות': ex, 'רווח': inc - ex };
    });
    const tot = months.reduce((s, m) => ({ i: s.i + m['הכנסות'], e: s.e + m['הוצאות'] }), { i: 0, e: 0 });
    months.push({ 'חודש': 'סה״כ', 'הכנסות': tot.i, 'הוצאות': tot.e, 'רווח': tot.i - tot.e });
    const b = biz();
    add('סיכום', [{ 'עסק': b.name, 'מספר עוסק': b.osek, 'שנה': y, 'סה״כ הכנסות': tot.i, 'סה״כ הוצאות': tot.e, 'רווח': tot.i - tot.e, 'תקרת עוסק פטור': num(b.ceiling), 'תשלומים בלי קבלה': pay.filter(p => !p.receipt_done).length }]);
    add('לפי חודשים', months);
    add('הכנסות', pay.map(p => ({ 'תאריך': p.date, 'לקוח': clientName(p.client_id), 'סכום': num(p.amount), 'אמצעי': METHODS[p.method], 'מספר קבלה': p.receipt_no || (p.receipt_done ? 'הופקה' : 'חסרה') })));
    add('הוצאות', exp.map(e => ({ 'תאריך': e.date, 'קטגוריה': EXP_CATS[e.category] || '', 'ספק': e.vendor, 'סכום': num(e.amount), 'יש צילום קבלה': e.photo_path ? 'כן' : 'לא', 'הערות': e.notes })));
    add('הוצאות לפי קטגוריה', Object.entries(EXP_CATS).map(([k, l]) => ({ 'קטגוריה': l, 'סכום': exp.filter(e => (e.category || 'other') === k).reduce((s, e) => s + num(e.amount), 0) })).filter(r => r['סכום'] > 0));
    wb.Workbook = { Views: [{ RTL: true }] };
    X.writeFile(wb, `סיכום-שנתי-${y}.xlsx`);
  }
  function buildWorkbook(X) {
    const wb = X.utils.book_new();
    const add = (name, rows) => X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows.length ? rows : [{}]), name);
    add('לקוחות', clients().map(c => ({ 'שם': c.name, 'טלפון': c.phone, 'מייל': c.email, 'כתובת': c.address, 'סוג': KIND[c.kind], 'ילדים': childNames(c), 'מחיר חודשי': c.monthly_amount, 'יתרה': balance(c.id), 'הערות': c.notes })));
    add('תשלומים', payments().sort((a, b) => a.date.localeCompare(b.date)).map(p => ({ 'תאריך': p.date, 'לקוח': clientName(p.client_id), 'סכום': num(p.amount), 'אמצעי': METHODS[p.method], 'קבלה הופקה': p.receipt_done ? 'כן' : 'לא', 'מספר קבלה': p.receipt_no, 'הערות': p.notes })));
    add('חיובים', charges().sort((a, b) => a.date.localeCompare(b.date)).map(c => ({ 'תאריך': c.date, 'לקוח': clientName(c.client_id), 'תיאור': c.description, 'סכום': num(c.amount) })));
    add('מחירון', S.all('gan_prices').map(p => ({ 'שירות': p.name, 'מחיר': num(p.amount), 'יחידה': UNITS[p.unit], 'לכל ילד': p.per_child ? 'כן' : '', 'גילאים': p.age_label, 'קטגוריה': CATS[p.category] })));
    add('מסמכים', S.all('gan_docs').map(d => ({ 'תאריך': (d.created_at || '').slice(0, 10), 'סוג': DOC_KINDS[d.kind], 'כותרת': d.title, 'לקוח': clientName(d.client_id), 'סכום': d.total, 'קישור': docUrl(d) })));
    add('עבודות', jobs().sort((a, b) => a.date.localeCompare(b.date)).map(j => ({ 'תאריך': j.date, 'משעה': j.start_time, 'עד': j.end_time, 'לקוח': clientName(j.client_id), 'עובדת': workerName(j.worker_id), 'סטטוס': STATUS[j.status], 'שעות': jobHours(j) || '', 'שכר עובדת': j.status === 'done' && j.worker_id ? jobPay(j) : '', 'הערות': j.notes })));
    add('תשלומים לעובדות', S.all('gan_worker_payments').sort((a, b) => a.date.localeCompare(b.date)).map(p => ({ 'תאריך': p.date, 'עובדת': workerName(p.worker_id), 'סכום': num(p.amount), 'אמצעי': METHODS[p.method], 'הערות': p.notes })));
    add('הוצאות', expenses().sort((a, b) => a.date.localeCompare(b.date)).map(e => ({ 'תאריך': e.date, 'קטגוריה': EXP_CATS[e.category] || '', 'ספק': e.vendor, 'סכום': num(e.amount), 'יש צילום': e.photo_path ? 'כן' : 'לא', 'הערות': e.notes })));
    wb.Workbook = { Views: [{ RTL: true }] };
    return wb;
  }

  function plusMenu() {
    openSheet(`<h2>מה מוסיפים?</h2><div class="menu-grid">
      <button data-a="oneoff"><span>🧸</span>יום חד-פעמי</button><button data-a="payment"><span>💰</span>תשלום</button><button data-a="charge"><span>🧾</span>חיוב</button><button data-a="client"><span>👪</span>לקוח</button>
      <button data-a="doc"><span>📄</span>מסמך</button><button data-a="quote"><span>💬</span>הצעת מחיר</button><button data-a="monthly"><span>🗓️</span>חיוב חודשי</button>
      <button data-a="expense"><span>📷</span>הוצאה</button><button data-a="sendPriceList"><span>🖼️</span>מחירון</button><button data-a="msg"><span>📱</span>הודעה</button><button data-a="holiday"><span>🏖️</span>חופש</button>${babysitOn() ? '<button data-a="job"><span>📅</span>עבודה ביומן</button>' : ''}
    </div>`, (el, close) => $$('[data-a]', el).forEach(b => b.onclick = () => close(() => act(b.dataset.a, {}))));
  }

  // ---------- יומן ועובדות ----------
  const STATUS = { planned: 'מתוכנן', active: 'בעבודה', done: 'בוצע', cancelled: 'בוטל' };
  const STATUS_COLOR = { planned: 'lilac', active: 'sun', done: 'mint', cancelled: '' };
  const PAY_TYPES = { hour: 'לפי שעה', job: 'סכום קבוע לעבודה' };
  const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  const jobs = () => S.all('gan_jobs');
  const workers = () => S.all('gan_workers').sort((a, b) => a.name.localeCompare(b.name, 'he'));
  const workerName = id => id ? ((S.get('gan_workers', id) || {}).name || 'עובדת') : ((biz().owner || 'אני') + ' (בעצמי)');
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const dow = iso => new Date(iso + 'T12:00:00').getDay();
  const dayName = iso => DAYS[dow(iso)];
  const weekStart = iso => addDays(iso, -dow(iso));
  const timeRange = j => [j.start_time, j.end_time].filter(Boolean).join('–');
  const hhmm = ts => new Date(ts).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
  const jobDetails = j => `יום ${dayName(j.date)} ${fmtDate(j.date)}${timeRange(j) ? ', ' + timeRange(j) : ''}`;
  function hoursBetween(a, b) {
    if (!a || !b) return 0; const [h1, m1] = a.split(':').map(Number), [h2, m2] = b.split(':').map(Number);
    let m = (h2 * 60 + m2) - (h1 * 60 + m1); if (m < 0) m += 1440; return Math.round(m / 60 * 100) / 100;
  }
  function jobHours(j) {
    if (j.hours != null && j.hours !== '') return num(j.hours);
    if (j.actual_start && j.actual_end) return Math.round((new Date(j.actual_end) - new Date(j.actual_start)) / 36e5 * 100) / 100;
    return hoursBetween(j.start_time, j.end_time);
  }
  function calcWorkerPay(j) {
    const w = j.worker_id && S.get('gan_workers', j.worker_id); if (!w) return null;
    return w.pay_type === 'job' ? num(w.rate) : Math.round(num(w.rate) * jobHours(j) * 100) / 100;
  }
  const jobPay = j => num(j.worker_pay != null ? j.worker_pay : calcWorkerPay(j));
  function workerBalance(wid) {
    const owed = jobs().filter(j => j.worker_id === wid && j.status === 'done').reduce((s, j) => s + jobPay(j), 0);
    const paid = S.all('gan_worker_payments').filter(p => p.worker_id === wid).reduce((s, p) => s + num(p.amount), 0);
    return owed - paid;
  }
  function jobRow(j, showDate) {
    return `<div class="row" data-act="jobSheet" data-id="${j.id}"><div style="min-width:54px;text-align:center;font-weight:700">${showDate ? `<div class="sub">${esc(dayName(j.date))}</div>${fmtDate(j.date).slice(0, 5)}` : esc(j.start_time || '—')}<div class="sub">${showDate ? esc(j.start_time || '') : esc(j.end_time || '')}</div></div>
      <div class="main"><div class="title" style="${j.status === 'cancelled' ? 'text-decoration:line-through;opacity:.6' : ''}">${esc(clientName(j.client_id))}</div>
        <div class="sub">👤 ${esc(workerName(j.worker_id))}${j.notes ? ' · ' + esc(j.notes) : ''}</div></div>
      <div class="end"><span class="badge ${STATUS_COLOR[j.status] || ''}">${STATUS[j.status] || ''}</span></div></div>`;
  }

  // ---------- הגן ----------
  const GAN_DEF = { start: '07:30', short_end: '13:00', long_end: '16:00', days: 5, fri_end: '12:00',
    rates: { short: { 1: '', 2: '', 3: '', 4: '', 5: '', 6: '' }, long: { 1: '', 2: '', 3: '', 4: '', 5: '', 6: '' } }, oneoff: { short: '', long: '' } };
  const LEN = { short: 'קצר', long: 'ארוך' };
  const GAN_MODES = { fixed: 'קבוע בגן', oneoff: 'חד-פעמי', none: 'לא בגן' };
  const DAY_LET = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳'];
  const DAYS_LBL = { 1: 'יום אחד בשבוע', 2: '2 ימים', 3: '3 ימים', 4: '4 ימים', 5: '5 ימים', 6: '6 ימים' };
  function gan() {
    const g = S.setting('gan', {}) || {};
    return { ...GAN_DEF, ...g, rates: { short: { ...GAN_DEF.rates.short, ...((g.rates || {}).short || {}) }, long: { ...GAN_DEF.rates.long, ...((g.rates || {}).long || {}) } },
      oneoff: { ...GAN_DEF.oneoff, ...(g.oneoff || {}) } };
  }
  const kidDays = k => String(k.days ?? '').split(',').filter(x => x !== '').map(Number).filter(n => n >= 0 && n <= 5).sort();
  const ganDays = () => gan().days == 6 ? 6 : 5;                                  // 5 = א׳–ה׳, 6 = א׳–ו׳
  const rateFor = (n, len) => n ? num(gan().rates[len === 'long' ? 'long' : 'short'][Math.min(ganDays(), n)]) : 0;
  const kidPrice = k => k.price != null && k.price !== '' ? num(k.price) : rateFor(kidDays(k).length, k.length);
  const fixedKids = c => (c.children || []).filter(k => k.name && k.mode === 'fixed');
  const fixedSum = c => fixedKids(c).reduce((s, k) => s + kidPrice(k), 0);
  const lenEnd = (len, iso) => iso && dow(iso) === 5 ? gan().fri_end : len === 'long' ? gan().long_end : gan().short_end;
  function kidSchedule(k) {
    if (k.mode === 'fixed') { const d = kidDays(k);
      return `<div class="sub kid-sched">🧸 ${d.length ? d.map(i => DAY_LET[i]).join(' ') : 'לא נבחרו ימים'} · יום ${LEN[k.length] || LEN.short}${kidPrice(k) ? ' · ' + money(kidPrice(k)) + ' לחודש' : ''}</div>`; }
    if (k.mode === 'oneoff') return `<div class="sub kid-sched">🧸 חד-פעמי${k.length ? ' · יום ' + LEN[k.length] : ''}</div>`;
    return '';
  }
  // מי בגן ביום מסוים: ילדים קבועים לפי ימי השבוע + ימים חד-פעמיים (חיובים עם gan_length)
  function ganDay(iso) {
    const wd = dow(iso); const out = [];
    if (holidayOn(iso)) return out;
    if (wd < ganDays()) clients().forEach(c => fixedKids(c).forEach(k => { if (kidDays(k).includes(wd)) out.push({ c, name: k.name, length: wd === 5 || k.length !== 'long' ? 'short' : 'long', allergies: k.allergies, date: iso }); }));
    charges().filter(x => x.date === iso && x.gan_length).forEach(x => {
      const c = S.get('gan_clients', x.client_id); const k = (c?.children || []).find(y => y.name === x.child_name);
      out.push({ c, name: x.child_name || c?.name || 'ילד/ה', length: x.gan_length === 'long' ? 'long' : 'short', allergies: k?.allergies, charge: x, date: iso });
    });
    return out.sort((a, b) => (a.length === b.length ? 0 : a.length === 'short' ? -1 : 1) || a.name.localeCompare(b.name, 'he'));
  }
  function ganRow(x) {
    const nn = notes().filter(n => n.date === x.date && n.child_name === x.name).length;
    return `<div class="row" data-act="kidNote" data-cid="${x.c?.id || ''}" data-kid="${esc(x.name)}" data-date="${x.date || ''}" data-charge="${x.charge?.id || ''}">
      <div class="avatar ${x.length === 'long' ? 'long' : ''}">${esc(initials(x.name))}</div>
      <div class="main"><div class="title">${esc(x.name)}${x.allergies ? ' ⚠️' : ''}${nn ? ' 📝' : ''}</div><div class="sub">${esc(x.c?.name || '')}${x.allergies ? ' · אלרגיות: ' + esc(x.allergies) : ''}</div></div>
      <div class="end"><span class="badge ${x.length === 'long' ? 'lilac' : 'mint'}">${LEN[x.length]} · עד ${esc(lenEnd(x.length, x.date))}</span>${x.charge ? '<div style="margin-top:3px"><span class="badge sun">חד-פעמי</span></div>' : ''}</div></div>`;
  }

  views.gan = (q) => {
    let d = q.get('d') || todayISO(); const tab = q.get('tab') || 'day';
    const ws = weekStart(d); const week = [...Array(ganDays())].map((_, i) => addDays(ws, i));
    const g = gan(); const kids = ganDay(d); const nS = kids.filter(x => x.length === 'short').length;
    const allFixed = clients().flatMap(c => fixedKids(c));
    const income = clients().reduce((s, c) => s + fixedSum(c), 0);
    const nav = `<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">
        <button class="btn secondary small" data-day="${addDays(ws, -7)}">→</button>
        <b style="flex:1;text-align:center">${fmtDate(ws).slice(0, 5)} – ${fmtDate(addDays(ws, ganDays() - 1))}</b>
        <button class="btn secondary small" data-day="${addDays(ws, 7)}">←</button>
        ${d !== todayISO() ? `<button class="btn small" data-day="${todayISO()}">היום</button>` : ''}</div>`;
    const seg = `<div class="seg"><button class="${tab === 'day' ? 'on' : ''}" data-tab="day">📋 לפי יום</button><button class="${tab === 'week' ? 'on' : ''}" data-tab="week">🗓️ סידור שבועי</button></div>`;
    let body;
    if (tab === 'week') {
      body = `<div class="card roster-card"><table class="roster"><thead><tr><th>יום</th><th>קצר <small>עד ${esc(g.short_end)}</small></th><th>ארוך <small>עד ${esc(g.long_end)}</small></th></tr></thead><tbody>
        ${week.map(x => { const k = ganDay(x); const chip = y => `<span class="kchip ${y.length}">${esc(y.name)}${y.charge ? ' ✦' : ''}</span>`;
          const hol = holidayOn(x); if (hol) return `<tr data-day="${x}" data-tabto="day"><td><b>${DAYS[dow(x)]}</b><div class="sub">${fmtDate(x).slice(0, 5)}</div></td><td colspan="2" style="text-align:center">🏖️ ${esc(hol.title)}</td></tr>`;
          return `<tr class="${x === todayISO() ? 'today' : ''}" data-day="${x}" data-tabto="day"><td><b>${DAYS[dow(x)]}</b><div class="sub">${fmtDate(x).slice(0, 5)}${dow(x) === 5 ? ` · עד ${esc(g.fri_end)}` : ''}</div><span class="rcount">${k.length}</span></td>
            <td>${k.filter(y => y.length === 'short').map(chip).join('') || '<span class="sub">—</span>'}</td><td>${k.filter(y => y.length === 'long').map(chip).join('') || '<span class="sub">—</span>'}</td></tr>`; }).join('')}
        </tbody></table><p class="hint" style="margin:8px 0 0">✦ = יום חד-פעמי · לחיצה על יום פותחת את הרשימה שלו</p></div>`;
    } else {
      const hol = holidayOn(d);
      body = `<div class="week ${ganDays() === 6 ? 'six' : 'five'}">${week.map(x => { const n = ganDay(x).length;
          return `<button class="${x === d ? 'on' : ''} ${x === todayISO() ? 'today' : ''}" data-day="${x}"><small>${DAY_LET[dow(x)]}</small><b>${+x.slice(8)}</b><i>${holidayOn(x) ? '🏖️' : n ? n : ''}</i></button>`; }).join('')}</div>
        <h3>יום ${dayName(d)}, ${fmtDate(d)}</h3>
        ${hol ? `<div class="card" data-go="#/holidays" style="cursor:pointer;background:var(--sun-soft)">🏖️ <b>חופש: ${esc(hol.title)}</b> – הגן סגור${hol.start !== hol.end ? ` (${fmtDate(hol.start).slice(0, 5)}–${fmtDate(hol.end).slice(0, 5)})` : ''}</div>` : ''}
        ${kids.length ? `<div class="card gan-sum"><b>${kids.length} ילדים</b> · ${nS} קצר · ${kids.length - nS} ארוך<div class="sub">פתיחה ${esc(g.start)} · ${dow(d) === 5 ? `יום שישי עד ${esc(g.fri_end)}` : `קצר עד ${esc(g.short_end)} · ארוך עד ${esc(g.long_end)}`}</div></div>
          <p class="hint" style="margin:-4px 0 8px">לחיצה על ילד/ה – הערה יומית 📝</p>` : ''}
        <div class="list">${kids.length ? kids.map(ganRow).join('') : hol ? '' : `<div class="empty">${dow(d) === 6 || dow(d) >= ganDays() ? 'הגן סגור ביום הזה' : 'אין ילדים ביום הזה'}</div>`}</div>`;
    }
    return `${nav}${seg}${body}
      <div class="grid2" style="margin:12px 0">
        <div class="stat mint"><div class="label">ילדים קבועים</div><div class="value">${allFixed.length}</div></div>
        <div class="stat lilac"><div class="label">הכנסה חודשית צפויה</div><div class="value">${money(income)}</div></div></div>
      ${!Object.values(g.rates.short).some(Boolean) && !Object.values(g.rates.long).some(Boolean) ? '<div class="card" data-act="ganSettings" style="cursor:pointer;background:var(--sun-soft)">💲 עוד לא הוגדר מחירון לגן – לחצו כדי למלא מחירים ושעות</div>' : ''}
      <div class="actions"><button class="btn coral" data-act="oneoff" data-date="${d}">+ יום חד-פעמי</button><button class="btn" data-act="client">+ ילד/ה חדש/ה</button></div>
      <div class="menu-grid gan-tools">
        <button data-go="#/holidays"><span>🏖️</span>לוח חופשים</button><button data-go="#/birthdays"><span>🎂</span>ימי הולדת</button>
        <button data-go="#/health"><span>🩺</span>בריאות ואלרגיות</button><button data-go="#/waitlist"><span>📝</span>רשימת המתנה${waiting().length ? ` (${waiting().length})` : ''}</button>
        <button data-act="ganSettings"><span>⚙️</span>מחירון ושעות</button><button data-act="yearEnd"><span>🎓</span>סגירת שנה</button></div>`;
  };

  function ganSettingsForm() {
    const g = gan();
    openSheet(`<h2>🧸 הגדרות ומחירון הגן</h2><form>
      <h3>שעות</h3>
      <div class="inline"><label class="f"><span>פתיחה</span><input type="time" name="start" value="${esc(g.start)}"></label>
        <label class="f"><span>סוף יום קצר</span><input type="time" name="short_end" value="${esc(g.short_end)}"></label>
        <label class="f"><span>סוף יום ארוך</span><input type="time" name="long_end" value="${esc(g.long_end)}"></label></div>
      <h3>ימי פעילות</h3>
      <div class="seg" id="daysSeg"><button type="button" data-n="5" class="${ganDays() === 5 ? 'on' : ''}">5 ימים (א׳–ה׳)</button><button type="button" data-n="6" class="${ganDays() === 6 ? 'on' : ''}">6 ימים (א׳–ו׳)</button></div>
      <input type="hidden" name="days" value="${ganDays()}">
      <label class="f" id="friBox"><span>שעת סיום ביום שישי (כולם יום קצר)</span><input type="time" name="fri_end" value="${esc(g.fri_end)}"></label>
      <h3>מחיר חודשי לילד (₪)</h3>
      <div class="rates"><div class="rh"></div><div class="rh">קצר</div><div class="rh">ארוך</div>
        ${[1, 2, 3, 4, 5, 6].map(n => `<div class="rl r6-${n}">${DAYS_LBL[n]}</div>
          <input class="r6-${n}" name="r_short_${n}" inputmode="decimal" value="${esc(g.rates.short[n])}" placeholder="₪">
          <input class="r6-${n}" name="r_long_${n}" inputmode="decimal" value="${esc(g.rates.long[n])}" placeholder="₪">`).join('')}</div>
      <h3>יום חד-פעמי (₪ ליום)</h3>
      <div class="inline"><label class="f"><span>יום קצר</span><input name="o_short" inputmode="decimal" value="${esc(g.oneoff.short)}"></label>
        <label class="f"><span>יום ארוך</span><input name="o_long" inputmode="decimal" value="${esc(g.oneoff.long)}"></label></div>
      <p class="hint">💡 המחיר החודשי של כל ילד/ה ממולא אוטומטית מהטבלה לפי מספר הימים בשבוע ואורך היום. אפשר לשנות מחיר לילד/ה מסוים/ת בכרטיס הלקוח.</p>
      <div class="card" style="background:var(--sun-soft)">📝 <b>חישוב יחסי לחודש האחרון (אב)</b> – צריך לעדכן: עוד לא נקבעה שיטת החישוב. בינתיים מתקנים את הסכום ידנית בחיוב החודשי.</div>
      <div class="actions"><button class="btn" type="submit">שמירה</button></div></form>`,
      (el, close) => {
        const updDays = () => { const six = $('[name=days]', el).value === '6'; $('#friBox', el).style.display = six ? '' : 'none'; $$('.r6-6', el).forEach(x => x.style.display = six ? '' : 'none'); };
        $$('#daysSeg button', el).forEach(b => b.onclick = () => { $$('#daysSeg button', el).forEach(x => x.classList.toggle('on', x === b)); $('[name=days]', el).value = b.dataset.n; updDays(); });
        updDays();
        $('form', el).onsubmit = e => {
          e.preventDefault(); const f = formData($('form', el)); const v = x => x === '' ? '' : num(x);
          const rates = { short: {}, long: {} };
          [1, 2, 3, 4, 5, 6].forEach(n => { rates.short[n] = v(f['r_short_' + n]); rates.long[n] = v(f['r_long_' + n]); });
          S.setSetting('gan', { ...(S.setting('gan', {}) || {}), start: f.start || GAN_DEF.start, short_end: f.short_end || GAN_DEF.short_end, long_end: f.long_end || GAN_DEF.long_end,
            days: f.days === '6' ? 6 : 5, fri_end: f.fri_end || GAN_DEF.fri_end, rates, oneoff: { short: v(f.o_short), long: v(f.o_long) } });
          close(() => toast('המחירון נשמר ✓'));
        };
      });
  }

  function oneoffForm({ date } = {}) {
    const g = gan();
    openSheet(`<h2>🧸 יום גן חד-פעמי</h2><form>
      <label class="f"><span>לקוח (משפחה)</span><select name="client_id" required>${clientOptions(currentClientId())}</select></label>
      <label class="f"><span>ילד/ה</span><select name="kid"></select></label>
      <label class="f" id="newKidBox" style="display:none"><span>שם הילד/ה</span><input name="new_kid"></label>
      <div class="inline"><label class="f"><span>תאריך</span><input type="date" name="date" required value="${esc(date || todayISO())}"></label>
        <label class="f"><span>אורך היום</span><select name="len">${Object.entries(LEN).map(([k, l]) => `<option value="${k}">יום ${l} (עד ${esc(lenEnd(k))})</option>`).join('')}</select></label></div>
      <label class="f"><span>מחיר (₪)</span><input name="amount" inputmode="decimal" required></label>
      <p class="hint" id="ooHint"></p>
      <div class="actions"><button class="btn" type="submit">שמירה</button></div></form>`,
      (el, close) => {
        const form = $('form', el); const cs = form.client_id, ks = form.kid, amt = form.amount;
        const fillKids = () => {
          const c = S.get('gan_clients', cs.value); const list = (c?.children || []).filter(k => k.name);
          ks.innerHTML = list.map(k => `<option value="${esc(k.name)}">${esc(k.name)}</option>`).join('') + '<option value="__new">+ ילד/ה אחר/ת…</option>';
          const ok = list.find(k => k.mode === 'oneoff') || list[0]; if (ok) { ks.value = ok.name; if (ok.length && !amt.dataset.touched) form.len.value = ok.length === 'long' ? 'long' : 'short'; }
          showNew(); price();
        };
        const showNew = () => { $('#newKidBox', el).style.display = ks.value === '__new' ? '' : 'none'; };
        const price = () => { const p = g.oneoff[form.len.value]; if (!amt.dataset.touched) amt.value = p === '' ? '' : num(p);
          $('#ooHint', el).textContent = p === '' ? 'אין מחיר ליום חד-פעמי במחירון הגן – אפשר לכתוב כאן או למלא ב"מחירון ושעות הגן"' : `לפי המחירון: ${money(p)}`; };
        cs.onchange = fillKids; ks.onchange = showNew; form.len.onchange = price; amt.oninput = () => { amt.dataset.touched = amt.value ? 1 : ''; };
        fillKids();
        form.onsubmit = e => {
          e.preventDefault(); const f = formData(form);
          const child = ks.value === '__new' ? f.new_kid : f.kid;
          if (!child) return toast('כתבו את שם הילד/ה');
          const c = S.get('gan_clients', f.client_id);
          if (ks.value === '__new' && c && !(c.children || []).some(k => k.name === child))
            S.put('gan_clients', { ...c, children: [...(c.children || []), { id: S.uuid(), name: child, mode: 'oneoff', length: f.len }] });
          S.put('gan_charges', { client_id: f.client_id, date: f.date, amount: num(f.amount), child_name: child, gan_length: f.len,
            description: `יום גן חד-פעמי (${LEN[f.len]}) · ${child} · ${fmtDate(f.date).slice(0, 5)}` });
          close(() => { toast('היום החד-פעמי נשמר ✓'); if (location.hash.startsWith('#/gan')) { history.replaceState(null, '', '#/gan?d=' + f.date); render(); } });
        };
      });
  }

  views.journal = (q) => {
    const d = q.get('d') || todayISO(); const ws = weekStart(d); const all = jobs();
    const week = [...Array(7)].map((_, i) => addDays(ws, i));
    const list = all.filter(j => j.date === d).sort((a, b) => (a.start_time || '').localeCompare(b.start_time || ''));
    return `<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">
        <button class="btn secondary small" data-day="${addDays(ws, -7)}">→</button>
        <b style="flex:1;text-align:center">${fmtDate(ws).slice(0, 5)} – ${fmtDate(addDays(ws, 6))}</b>
        <button class="btn secondary small" data-day="${addDays(ws, 7)}">←</button>
        ${d !== todayISO() ? `<button class="btn small" data-day="${todayISO()}">היום</button>` : ''}</div>
      <div class="week">${week.map(x => { const n = all.filter(j => j.date === x && j.status !== 'cancelled').length;
        return `<button class="${x === d ? 'on' : ''} ${x === todayISO() ? 'today' : ''}" data-day="${x}"><small>${DAYS[dow(x)].slice(0, 1)}׳</small><b>${+x.slice(8)}</b><i>${n ? n : ''}</i></button>`; }).join('')}</div>
      <h3>יום ${dayName(d)}, ${fmtDate(d)}</h3>
      <div class="list">${list.length ? list.map(j => jobRow(j)).join('') : '<div class="empty">אין עבודות ביום הזה</div>'}</div>
      <div class="actions"><button class="btn" data-act="job" data-date="${d}">+ עבודה</button><button class="btn secondary" data-act="dupWeek" data-ws="${ws}">⧉ שכפול השבוע לשבוע הבא</button></div>`;
  };

  function jobForm({ id, date, client_id } = {}) {
    const j = id ? { ...S.get('gan_jobs', id) } : { date: date || todayISO(), client_id, status: 'planned' };
    const prices = S.all('gan_prices').sort((a, b) => a.name.localeCompare(b.name, 'he'));
    openSheet(`<h2>${id ? 'עריכת עבודה' : 'עבודה חדשה'}</h2><form>
      <label class="f"><span>לקוח</span><select name="client_id" required>${clientOptions(j.client_id)}</select></label>
      <label class="f"><span>תאריך</span><input type="date" name="date" required value="${esc(j.date)}"></label>
      <div class="inline"><label class="f"><span>משעה</span><input type="time" name="start_time" value="${esc(j.start_time || '')}"></label>
        <label class="f"><span>עד שעה</span><input type="time" name="end_time" value="${esc(j.end_time || '')}"></label></div>
      <label class="f"><span>מי עובדת</span><select name="worker_id"><option value="">${esc(workerName(null))}</option>
        ${workers().filter(w => w.active !== false || w.id === j.worker_id).map(w => `<option value="${w.id}" ${w.id === j.worker_id ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>
      ${workers().length ? '' : '<p class="hint">כדי לשבץ עובדת, מוסיפים אותה ב: עוד ← עובדות.</p>'}
      <label class="f"><span>שירות מהמחירון (לחישוב החיוב)</span><select name="price_id"><option value="">—</option>${prices.map(p => `<option value="${p.id}" ${p.id === j.price_id ? 'selected' : ''}>${esc(p.name)} · ${money(p.amount)} ${UNITS[p.unit] || ''}</option>`).join('')}</select></label>
      <label class="f"><span>הערות</span><input name="notes" value="${esc(j.notes || '')}"></label>
      ${id ? `<div class="inline"><label class="f"><span>סטטוס</span><select name="status">${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${j.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="f"><span>שעות בפועל</span><input name="hours" inputmode="decimal" value="${esc(j.hours ?? '')}" placeholder="${esc(jobHours(j) || '')}"></label></div>`
        : `<label class="check"><input type="checkbox" name="repeat"> לחזור על העבודה כל שבוע</label>
        <label class="f" id="weeksBox" style="display:none"><span>כמה שבועות (כולל השבוע)</span><input name="weeks" inputmode="numeric" value="4"></label>`}
      <div class="actions"><button class="btn" type="submit">שמירה</button>${id ? '<button type="button" class="btn danger" id="del">מחיקה</button>' : ''}</div></form>`,
      (el, close) => {
        const form = $('form', el);
        if (form.repeat) form.repeat.onchange = () => { $('#weeksBox', el).style.display = form.repeat.checked ? '' : 'none'; };
        form.onsubmit = e => {
          e.preventDefault(); const f = formData(form);
          const row = { ...j, client_id: f.client_id, date: f.date, start_time: f.start_time || null, end_time: f.end_time || null, worker_id: f.worker_id || null,
            price_id: f.price_id || null, notes: f.notes, status: f.status || j.status || 'planned' };
          if (id) row.hours = f.hours !== '' ? num(f.hours) : null;
          if (row.status === 'done') row.worker_pay = calcWorkerPay(row);
          const saved = S.put('gan_jobs', row);
          let n = 1;
          if (!id && form.repeat.checked) {
            const weeks = Math.min(52, Math.max(1, num(f.weeks)));
            for (let i = 1; i < weeks; i++) { S.put('gan_jobs', { ...row, id: undefined, date: addDays(f.date, 7 * i) }); n++; }
          }
          close(() => { toast(n > 1 ? `נוצרו ${n} עבודות ✓` : 'נשמר ✓'); if (!id) { if (!location.hash.startsWith('#/journal')) go('#/journal?d=' + f.date); else history.replaceState(null, '', '#/journal?d=' + f.date), render(); } });
        };
        if (id) $('#del', el).onclick = () => close(() => confirmSheet('למחוק את העבודה?', 'מחיקה', () => { S.remove('gan_jobs', id); toast('נמחק'); }));
      });
  }

  function gcalUrl(j, c, w) {
    const d = j.date.replace(/-/g, ''); const t = x => x.replace(':', '') + '00'; let dates;
    if (j.start_time) {
      const end = j.end_time || j.start_time;
      const ed = (j.end_time && j.end_time < j.start_time) ? addDays(j.date, 1).replace(/-/g, '') : d;
      dates = `${d}T${t(j.start_time)}/${ed}T${t(end)}`;
    } else dates = `${d}/${addDays(j.date, 1).replace(/-/g, '')}`;
    const p = new URLSearchParams({ action: 'TEMPLATE', text: `${c?.name || 'עבודה'}${w ? ' – ' + w.name : ''}`, dates, ctz: 'Asia/Jerusalem',
      details: [j.notes, c?.phone ? 'טלפון: ' + c.phone : '', c && childNames(c) ? 'ילדים: ' + childNames(c) : ''].filter(Boolean).join('\n'), location: c?.address || '' });
    return 'https://calendar.google.com/calendar/render?' + p;
  }
  function jobChargeInfo(j, c) {
    const price = j.price_id && S.get('gan_prices', j.price_id); const h = jobHours(j);
    if (!price) return { amount: '', description: `עבודה · ${fmtDate(j.date)}${h ? ` · ${h} שעות` : ''}` };
    const kids = price.per_child ? Math.max(1, (c?.children || []).length) : 1;
    const qty = price.unit === 'hour' ? h : 1;
    return { amount: Math.round(priceFor(c, price) * qty * kids * 100) / 100,
      description: `${price.name} · ${fmtDate(j.date)}${price.unit === 'hour' && h ? ` · ${h} שעות` : ''}${kids > 1 ? ` · ${kids} ילדים` : ''}` };
  }

  function jobSheet(id) {
    const j = S.get('gan_jobs', id); if (!j) return;
    const c = S.get('gan_clients', j.client_id); const w = j.worker_id && S.get('gan_workers', j.worker_id);
    const h = jobHours(j); const running = j.actual_start && !j.actual_end;
    const charged = j.charge_id && S.get('gan_charges', j.charge_id);
    const ci = jobChargeInfo(j, c);
    const open = j.status !== 'done' && j.status !== 'cancelled';
    openSheet(`<h2>${esc(c?.name || 'עבודה')}</h2>
      <div class="card">
        <div class="kv"><span>מתי</span><span>${esc(jobDetails(j))}</span></div>
        <div class="kv"><span>מי עובדת</span><span>${esc(workerName(j.worker_id))}</span></div>
        ${c?.address ? `<div class="kv"><span>כתובת</span><a target="_blank" href="https://waze.com/ul?q=${encodeURIComponent(c.address)}">${esc(c.address)}</a></div>` : ''}
        <div class="kv"><span>סטטוס</span><span class="badge ${STATUS_COLOR[j.status] || ''}">${STATUS[j.status] || ''}</span></div>
        ${j.actual_start ? `<div class="kv"><span>שעון נוכחות</span><span>${hhmm(j.actual_start)} – ${j.actual_end ? hhmm(j.actual_end) : '<b id="tick"></b>'}</span></div>` : ''}
        ${h && !running ? `<div class="kv"><span>שעות</span><b>${h}</b></div>` : ''}
        ${w && j.status === 'done' ? `<div class="kv"><span>מגיע ל${esc(w.name)}</span><b>${money(jobPay(j))}</b></div>` : ''}
        ${j.notes ? `<div class="kv"><span>הערות</span><span>${esc(j.notes)}</span></div>` : ''}
      </div>
      ${open ? `<div class="actions">${running ? '<button class="btn coral" data-stop>⏹ סיימתי</button>' : '<button class="btn" data-start>▶️ התחלתי</button>'}<button class="btn secondary" data-done>✓ סמן שבוצע</button></div>` : ''}
      ${j.status === 'done' && c && !charged ? `<div class="actions"><button class="btn coral" data-charge>🧾 חיוב הלקוח${ci.amount ? ' · ' + money(ci.amount) : ''}</button></div>
        ${c.kind === 'monthly' ? '<p class="hint">ללקוח קבוע חודשי בדרך כלל לא צריך חיוב נפרד – החיוב החודשי מכסה.</p>' : ''}` : ''}
      ${charged ? `<p class="hint">✓ חויב: ${esc(charged.description)} · ${money(charged.amount)}</p>` : ''}
      <div class="actions"><button class="btn wa" data-client>📱 אישור ללקוח</button>${w ? `<button class="btn wa" data-worker>📱 שיבוץ ל${esc(w.name)}</button>` : ''}</div>
      <div class="actions"><button class="btn secondary" data-gcal>📅 ליומן גוגל</button><button class="btn secondary" data-dup>⧉ לשבוע הבא</button><button class="btn secondary" data-edit>✏️ עריכה</button></div>
      ${open ? '<div class="actions"><button class="btn danger" data-cancel>ביטול העבודה</button></div>' : ''}`,
      (el, close) => {
        const on = (sel, fn) => { const b = $(sel, el); if (b) b.onclick = fn; };
        const cur = () => S.get('gan_jobs', id);
        const reopen = () => close(() => jobSheet(id));
        const tick = $('#tick', el);
        if (tick) { const f = () => { if (!document.body.contains(tick)) return clearInterval(iv); const m = Math.max(0, Math.floor((Date.now() - new Date(j.actual_start)) / 60000)); tick.textContent = `⏱️ ${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; }; const iv = setInterval(f, 15000); f(); }
        on('[data-start]', () => { S.put('gan_jobs', { ...cur(), actual_start: new Date().toISOString(), actual_end: null, hours: null, status: 'active' }); reopen(); });
        on('[data-stop]', () => { const r = { ...cur(), actual_end: new Date().toISOString(), status: 'done' }; r.hours = Math.round((new Date(r.actual_end) - new Date(r.actual_start)) / 36e5 * 100) / 100; r.worker_pay = calcWorkerPay(r); S.put('gan_jobs', r); reopen(); });
        on('[data-done]', () => { const r = { ...cur(), status: 'done' }; r.hours = jobHours(r) || null; r.worker_pay = calcWorkerPay(r); S.put('gan_jobs', r); reopen(); });
        on('[data-cancel]', () => close(() => confirmSheet('לבטל את העבודה?', 'ביטול העבודה', () => { S.put('gan_jobs', { ...cur(), status: 'cancelled' }); toast('בוטל'); })));
        on('[data-charge]', () => close(() => chargeForm({ client_id: j.client_id, prefill: { ...ci, date: j.date }, jobId: id })));
        on('[data-client]', () => close(() => compose({ client: c, key: 'booking', vars: { 'פרטים': jobDetails(j) + (w ? `, תגיע ${w.name}` : '') } })));
        on('[data-worker]', () => close(() => compose({ client: c, key: 'worker', phone: w.phone, email: '',
          vars: { 'שם_עובדת': w.name, 'פרטים': jobDetails(j), 'כתובת': c?.address || '', 'הערות': [j.notes, c && childNames(c) ? 'ילדים: ' + childNames(c) : ''].filter(Boolean).join('\n') } })));
        on('[data-gcal]', () => window.open(gcalUrl(j, c, w), '_blank'));
        on('[data-dup]', () => { const n = S.put('gan_jobs', { client_id: j.client_id, worker_id: j.worker_id, price_id: j.price_id, notes: j.notes, start_time: j.start_time, end_time: j.end_time, date: addDays(j.date, 7), status: 'planned' });
          close(() => { toast('שוכפל לשבוע הבא ✓'); jobSheet(n.id); }); });
        on('[data-edit]', () => close(() => jobForm({ id })));
      });
  }

  function dupWeek(ws) {
    const we = addDays(ws, 6);
    const src = jobs().filter(j => j.date >= ws && j.date <= we && j.status !== 'cancelled');
    if (!src.length) return toast('אין עבודות בשבוע הזה');
    const key = j => `${j.client_id}|${j.date}|${j.start_time || ''}|${j.worker_id || ''}`;
    const exist = new Set(jobs().map(key));
    const todo = src.map(j => ({ client_id: j.client_id, worker_id: j.worker_id, price_id: j.price_id, notes: j.notes, start_time: j.start_time, end_time: j.end_time, date: addDays(j.date, 7), status: 'planned' })).filter(j => !exist.has(key(j)));
    if (!todo.length) return toast('השבוע הבא כבר מכיל את העבודות האלה');
    confirmSheet(`להעתיק ${todo.length} עבודות לשבוע הבא?`, 'העתקה', () => { todo.forEach(j => S.put('gan_jobs', j)); toast(`הועתקו ${todo.length} עבודות ✓`); history.replaceState(null, '', '#/journal?d=' + addDays(ws, 7)); render(); }, false);
  }

  views.workers = () => {
    const list = workers();
    return `<div class="list">${list.length ? list.map(w => { const b = workerBalance(w.id); return `<div class="row" data-go="#/worker/${w.id}"><div class="avatar" style="background:var(--mint-soft);color:var(--mint)">${esc(initials(w.name))}</div>
      <div class="main"><div class="title">${esc(w.name)}${w.active === false ? ' <span class="badge">לא פעילה</span>' : ''}</div><div class="sub">${money(w.rate)} ${w.pay_type === 'job' ? 'לעבודה' : 'לשעה'}</div></div>
      <div class="end ${b > 0.009 ? 'debt' : ''}">${b > 0.009 ? 'מגיע ' + money(b) : ''}</div></div>`; }).join('') : '<div class="empty">עדיין אין עובדות</div>'}</div>
      <button class="btn block" data-act="worker">+ עובדת חדשה</button>`;
  };
  views.worker = (q, id) => {
    const w = S.get('gan_workers', id); if (!w) return '<div class="empty">העובדת לא נמצאה</div>';
    const mk = q.get('m') || monthKey();
    const wj = jobs().filter(j => j.worker_id === id && monthKey(j.date) === mk && j.status !== 'cancelled').sort((a, b) => b.date.localeCompare(a.date) || (b.start_time || '').localeCompare(a.start_time || ''));
    const done = wj.filter(j => j.status === 'done');
    const hours = done.reduce((s, j) => s + jobHours(j), 0); const pay = done.reduce((s, j) => s + jobPay(j), 0);
    const pays = S.all('gan_worker_payments').filter(p => p.worker_id === id && monthKey(p.date) === mk).sort((a, b) => b.date.localeCompare(a.date));
    const bal = workerBalance(id);
    return `<div class="card"><div style="display:flex;gap:12px;align-items:center">
        <div class="avatar" style="width:52px;height:52px;font-size:20px;background:var(--mint-soft);color:var(--mint)">${esc(initials(w.name))}</div>
        <div style="flex:1"><div style="font-size:20px;font-weight:700">${esc(w.name)}</div><div class="sub">${money(w.rate)} ${w.pay_type === 'job' ? 'לעבודה' : 'לשעה'}</div></div>
        <button class="btn secondary small" data-act="editWorker" data-id="${id}">✏️ עריכה</button></div>
        ${w.phone ? `<div class="kv" style="margin-top:10px"><span>טלפון</span><a href="tel:${esc(w.phone)}">${esc(w.phone)}</a></div>` : ''}
        ${w.notes ? `<div class="kv"><span>הערות</span><span>${esc(w.notes)}</span></div>` : ''}</div>
      <div class="stat ${bal > 0.009 ? 'coral' : 'mint'}" style="margin-bottom:12px"><div class="label">${bal > 0.009 ? 'מגיע לה (סה״כ)' : 'אין יתרה לתשלום'}</div><div class="value">${money(Math.max(0, bal))}</div></div>
      <div class="actions" style="margin-top:0;margin-bottom:12px"><button class="btn" data-act="workerPay" data-id="${id}" data-amount="${Math.max(0, Math.round(bal * 100) / 100)}">💸 תשלום לעובדת</button>
        <button class="btn wa" data-act="workerMsg" data-id="${id}">📱 הודעה</button></div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">
        <button class="btn secondary small" data-month="${shiftMonth(mk, -1)}">→</button><b style="flex:1;text-align:center">${monthName(mk)}</b>
        <button class="btn secondary small" data-month="${shiftMonth(mk, 1)}">←</button></div>
      <div class="grid2" style="margin-bottom:12px"><div class="stat lilac"><div class="label">שעות שבוצעו</div><div class="value">${Math.round(hours * 100) / 100}</div></div>
        <div class="stat sun"><div class="label">שכר החודש</div><div class="value">${money(pay)}</div></div></div>
      <h3>עבודות</h3><div class="list">${wj.length ? wj.map(j => jobRow(j, true)).join('') : '<div class="empty">אין עבודות בחודש הזה</div>'}</div>
      <h3>תשלומים לעובדת</h3><div class="list">${pays.length ? pays.map(p => `<div class="row" data-act="workerPay" data-id="${id}" data-pid="${p.id}"><div style="font-size:22px">💸</div>
        <div class="main"><div class="title">${money(p.amount)}</div><div class="sub">${fmtDate(p.date)}${p.method ? ' · ' + esc(METHODS[p.method] || '') : ''}${p.notes ? ' · ' + esc(p.notes) : ''}</div></div></div>`).join('') : '<div class="empty">אין תשלומים בחודש הזה</div>'}</div>`;
  };
  function workerForm(id) {
    const w = id ? { ...S.get('gan_workers', id) } : { pay_type: 'hour', active: true };
    openSheet(`<h2>${id ? 'עריכת עובדת' : 'עובדת חדשה'}</h2><form>
      <label class="f"><span>שם</span><input name="name" required value="${esc(w.name || '')}"></label>
      <label class="f"><span>טלפון (לשליחת שיבוצים בוואטסאפ)</span><input name="phone" inputmode="tel" value="${esc(w.phone || '')}"></label>
      <div class="inline"><label class="f"><span>אופן תשלום</span><select name="pay_type">${Object.entries(PAY_TYPES).map(([k, l]) => `<option value="${k}" ${w.pay_type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="f"><span>סכום (₪)</span><input name="rate" inputmode="decimal" value="${esc(w.rate ?? '')}"></label></div>
      <label class="f"><span>הערות</span><input name="notes" value="${esc(w.notes || '')}"></label>
      <label class="check"><input type="checkbox" name="active" ${w.active !== false ? 'checked' : ''}> פעילה (מופיעה בשיבוץ)</label>
      <div class="actions"><button class="btn" type="submit">שמירה</button>${id ? '<button type="button" class="btn danger" id="del">מחיקה</button>' : ''}</div></form>`,
      (el, close) => {
        const form = $('form', el);
        form.onsubmit = e => { e.preventDefault(); const f = formData(form);
          const saved = S.put('gan_workers', { ...w, ...f, rate: num(f.rate), active: form.active.checked });
          close(() => { toast('נשמר ✓'); if (!id) go('#/worker/' + saved.id); }); };
        if (id) $('#del', el).onclick = () => close(() => confirmSheet(`למחוק את ${w.name}? העבודות שלה יישארו ביומן.`, 'מחיקה', () => { S.remove('gan_workers', id); go('#/workers'); toast('נמחק'); }));
      });
  }
  function workerPayForm(workerId, pid, amount) {
    const p = pid ? { ...S.get('gan_worker_payments', pid) } : { worker_id: workerId, date: todayISO(), method: 'cash', amount: amount || '' };
    openSheet(`<h2>💸 ${pid ? 'עריכת תשלום' : 'תשלום ל' + esc((S.get('gan_workers', workerId) || {}).name || '')}</h2><form>
      <div class="inline"><label class="f"><span>סכום (₪)</span><input name="amount" inputmode="decimal" required value="${esc(p.amount ?? '')}"></label>
        <label class="f"><span>תאריך</span><input type="date" name="date" required value="${esc(p.date)}"></label></div>
      <label class="f"><span>אמצעי</span><select name="method">${Object.entries(METHODS).map(([k, l]) => `<option value="${k}" ${p.method === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f"><span>הערות</span><input name="notes" value="${esc(p.notes || '')}"></label>
      <div class="actions"><button class="btn" type="submit">שמירה</button>${pid ? '<button type="button" class="btn danger" id="del">מחיקה</button>' : ''}</div></form>`,
      (el, close) => {
        const form = $('form', el);
        form.onsubmit = e => { e.preventDefault(); const f = formData(form); S.put('gan_worker_payments', { ...p, ...f, amount: num(f.amount) }); close(() => toast('נשמר ✓')); };
        if (pid) $('#del', el).onclick = () => close(() => confirmSheet('למחוק את התשלום?', 'מחיקה', () => { S.remove('gan_worker_payments', pid); toast('נמחק'); }));
      });
  }

  // ---------- הוצאות ----------
  const EXP_CATS = { toys: 'ציוד, צעצועים ויצירה', food: 'מזון וכיבוד', travel: 'נסיעות ודלק', phone: 'טלפון ואינטרנט', software: 'תוכנה והנהלת חשבונות',
    ads: 'פרסום', insurance: 'ביטוח', training: 'השתלמויות', cleaning: 'חומרי ניקיון', other: 'אחר' };
  const expenses = () => S.all('gan_expenses');
  async function compressImage(file) {
    if (!file.type.startsWith('image/')) return file;
    const bmp = await createImageBitmap(file).catch(() => null); if (!bmp) return file;
    const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * s); cv.height = Math.round(bmp.height * s);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    return new Promise(r => cv.toBlob(b => r(b || file), 'image/jpeg', 0.82));
  }
  function expenseForm(id) {
    const x = id ? { ...S.get('gan_expenses', id) } : { id: S.uuid(), date: todayISO(), category: 'toys' };
    let newFile = null;
    openSheet(`<h2>${id ? 'עריכת הוצאה' : 'הוצאה חדשה'}</h2><form>
      <div class="actions" style="margin-top:0"><label class="btn coral" style="flex:1">📷 צילום קבלה<input type="file" accept="image/*" capture="environment" hidden data-file></label>
        <label class="btn secondary" style="flex:1">🖼️ מהגלריה / קובץ<input type="file" accept="image/*,application/pdf" hidden data-file></label></div>
      <div id="ph" style="margin:10px 0"></div>
      <div class="inline"><label class="f"><span>סכום (₪)</span><input name="amount" inputmode="decimal" required value="${esc(x.amount ?? '')}"></label>
        <label class="f"><span>תאריך</span><input type="date" name="date" required value="${esc(x.date)}"></label></div>
      <label class="f"><span>קטגוריה</span><select name="category">${Object.entries(EXP_CATS).map(([k, l]) => `<option value="${k}" ${x.category === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f"><span>ספק / חנות</span><input name="vendor" value="${esc(x.vendor || '')}"></label>
      <label class="f"><span>הערות</span><input name="notes" value="${esc(x.notes || '')}"></label>
      <div class="actions"><button class="btn" type="submit">שמירה</button>${id ? '<button type="button" class="btn danger" id="del">מחיקה</button>' : ''}</div></form>`,
      (el, close) => {
        const form = $('form', el); const ph = $('#ph', el);
        const show = (url, isPdf) => { ph.innerHTML = isPdf ? `<div class="card">📄 קובץ PDF מצורף ${url ? `· <a href="${url}" target="_blank">פתיחה</a>` : ''}</div>`
          : `<a href="${url}" target="_blank"><img src="${url}" style="max-width:100%;max-height:260px;border-radius:12px;box-shadow:var(--shadow)"></a>`; };
        if (x.photo_path) { ph.innerHTML = '<div class="hint">טוען צילום…</div>'; S.fileUrl(x.photo_path).then(u => u ? show(u, x.photo_path.endsWith('.pdf')) : (ph.innerHTML = '<div class="hint">הצילום יוצג כשיהיה אינטרנט</div>')); }
        $$('[data-file]', el).forEach(inp => inp.onchange = async () => {
          const f = inp.files[0]; if (!f) return;
          ph.innerHTML = '<div class="hint">מעבד…</div>';
          newFile = await compressImage(f);
          show(URL.createObjectURL(newFile), f.type === 'application/pdf');
        });
        form.onsubmit = async e => {
          e.preventDefault(); const f = formData(form);
          const row = { ...x, date: f.date, amount: num(f.amount), category: f.category, vendor: f.vendor, notes: f.notes };
          if (newFile) {
            const ext = newFile.type === 'application/pdf' ? 'pdf' : 'jpg';
            row.photo_path = `${f.date.slice(0, 4)}/${x.id}-${Date.now()}.${ext}`;
            await S.queueFile(row.photo_path, newFile);
          }
          S.put('gan_expenses', row);
          close(() => toast('ההוצאה נשמרה ✓'));
        };
        if (id) $('#del', el).onclick = () => close(() => confirmSheet('למחוק את ההוצאה?', 'מחיקה', () => { S.remove('gan_expenses', id); toast('נמחק'); }));
      });
  }

  // ---------- דוחות ----------
  views.reports = (q) => {
    const y = q.get('y') || todayISO().slice(0, 4);
    const inY = r => (r.date || '').startsWith(y);
    const pay = payments().filter(inY), exp = expenses().filter(inY), chg = charges().filter(inY);
    const months = [...Array(12)].map((_, i) => {
      const k = `${y}-${String(i + 1).padStart(2, '0')}`;
      const inc = pay.filter(p => monthKey(p.date) === k).reduce((s, p) => s + num(p.amount), 0);
      const ex = exp.filter(p => monthKey(p.date) === k).reduce((s, p) => s + num(p.amount), 0);
      const ch = chg.filter(p => monthKey(p.date) === k).reduce((s, p) => s + num(p.amount), 0);
      return { k, inc, ex, ch, profit: inc - ex };
    });
    const tInc = months.reduce((s, m) => s + m.inc, 0), tEx = months.reduce((s, m) => s + m.ex, 0);
    const max = Math.max(1, ...months.map(m => Math.max(m.inc, m.ex)));
    const byCat = Object.entries(EXP_CATS).map(([k, l]) => ({ l, v: exp.filter(e => (e.category || 'other') === k).reduce((s, e) => s + num(e.amount), 0) })).filter(c => c.v > 0).sort((a, b) => b.v - a.v);
    const byClient = clients().map(c => ({ c, v: pay.filter(p => p.client_id === c.id).reduce((s, p) => s + num(p.amount), 0) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v);
    const ceiling = num(biz().ceiling) || 1; const pct = Math.min(100, tInc / ceiling * 100);
    const noReceipt = pay.filter(p => !p.receipt_done).length;
    return `<div style="display:flex;align-items:center;gap:8px;margin-bottom:12px">
        <button class="btn secondary small" data-year="${+y - 1}">→</button><b style="flex:1;text-align:center;font-size:18px">${y}</b>
        <button class="btn secondary small" data-year="${+y + 1}">←</button></div>
      <div class="grid2"><div class="stat mint"><div class="label">הכנסות</div><div class="value">${money(tInc)}</div></div>
        <div class="stat coral"><div class="label">הוצאות</div><div class="value">${money(tEx)}</div></div></div>
      <div class="stat lilac" style="margin-top:12px"><div class="label">רווח (הכנסות פחות הוצאות)</div><div class="value">${money(tInc - tEx)}</div></div>
      <div class="card" style="margin-top:12px"><div class="kv" style="border:0"><span>תקרת עוסק פטור</span><b>${Math.round(pct)}%</b></div>
        <div class="meter ${pct >= 100 ? 'over' : pct >= 85 ? 'warn' : ''}"><div style="width:${pct}%"></div></div></div>
      ${noReceipt ? `<div class="card" style="background:var(--sun-soft)" data-go="#/money?tab=payments&noreceipt=1">⚠️ ${noReceipt} תשלומים בשנה הזו בלי קבלה</div>` : ''}
      <h3>לפי חודשים</h3>
      <div class="card">${months.map(m => `<div style="padding:6px 0;border-bottom:1px dashed var(--line)">
        <div style="display:flex;justify-content:space-between;font-size:14px"><b>${monthName(m.k).split(' ')[0]}</b><span>${money(m.inc)} · <span class="debt">${money(m.ex)}</span> · <b>${money(m.profit)}</b></span></div>
        <div style="display:flex;gap:3px;margin-top:4px"><div style="height:6px;border-radius:3px;background:var(--mint);width:${m.inc / max * 100}%"></div></div>
        <div style="display:flex;gap:3px;margin-top:2px"><div style="height:6px;border-radius:3px;background:var(--coral);width:${m.ex / max * 100}%"></div></div></div>`).join('')}
        <p class="hint" style="margin:8px 0 0">ירוק = הכנסות · כתום = הוצאות · בסוף השורה: רווח</p></div>
      ${byCat.length ? `<h3>הוצאות לפי קטגוריה</h3><div class="card">${byCat.map(c => `<div class="kv"><span>${esc(c.l)}</span><b>${money(c.v)}</b></div>`).join('')}</div>` : ''}
      ${byClient.length ? `<h3>הכנסות לפי לקוח</h3><div class="card">${byClient.slice(0, 15).map(x => `<div class="kv"><span>${esc(x.c.name)}</span><b>${money(x.v)}</b></div>`).join('')}</div>` : ''}
      <div class="actions"><button class="btn" data-act="annualExport" data-y="${y}">📤 סיכום שנתי לרו״ח (אקסל)</button></div>`;
  };

  // ---------- גיבוי ----------
  const LAST_BACKUP = 'gan_last_backup';
  const backupDue = () => { const t = +localStorage.getItem(LAST_BACKUP) || 0; return (clients().length || payments().length) && Date.now() - t > 7 * 864e5; };
  async function backupNow() {
    let X; try { X = await loadXLSX(); } catch (er) { return toast(er.message); }
    const wb = buildWorkbook(X);
    const out = X.write(wb, { bookType: 'xlsx', type: 'array' });
    const name = `גיבוי-ניהול-הגן-${todayISO()}.xlsx`;
    const file = new File([out], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); localStorage.setItem(LAST_BACKUP, Date.now()); toast('הגיבוי נשלח ✓'); render(true); }
      catch { }
    } else { X.writeFile(wb, name); localStorage.setItem(LAST_BACKUP, Date.now()); toast('הקובץ הורד ✓'); render(true); }
  }
  function backupSheet() {
    const t = +localStorage.getItem(LAST_BACKUP) || 0;
    openSheet(`<h2>💾 גיבוי לגוגל דרייב</h2>
      <p>כל הנתונים כבר שמורים בענן. הגיבוי הוא עותק נוסף בקובץ אקסל, אצלכם בדרייב.</p>
      <p class="hint">לוחצים "גיבוי עכשיו", בתפריט השיתוף בוחרים <b>Drive</b>, ושומרים בתיקייה. האפליקציה תזכיר כל שבוע במסך הבית.</p>
      <div class="card">גיבוי אחרון מהמכשיר הזה: <b>${t ? new Date(t).toLocaleDateString('he-IL') : 'עוד לא'}</b></div>
      <button class="btn block" data-b>💾 גיבוי עכשיו</button>`, (el, close) => { $('[data-b]', el).onclick = () => close(() => backupNow()); });
  }

  // ---------- מייל ישיר ----------
  async function sendDirectMail(to, subject, text) {
    if (!navigator.onLine) return { error: 'offline' };
    const { data, error } = await S.sb.functions.invoke('gan-send-mail', { body: { to, subject, text, fromName: biz().name } });
    if (error) return { error: error.message };
    return data || { error: 'unknown' };
  }
  function mailSettings() {
    const p = prefs();
    openSheet(`<h2>✉️ שליחת מייל ישירה</h2>
      <p>במצב רגיל, כפתור המייל פותח טיוטה מוכנה בג'ימייל ולוחצים "שלח". במצב ישיר, המייל נשלח מהאפליקציה עצמה מהכתובת העסקית, בלי לצאת ממנה.</p>
      <div class="card"><b>הגדרה חד-פעמית (עושים בעצמכם, 5 דקות):</b>
        <ol style="margin:8px 0 0;padding-inline-start:20px;line-height:1.8">
          <li>נכנסים לחשבון הגוגל של המייל העסקי ← <b>אבטחה</b> ← מפעילים <b>אימות דו-שלבי</b> (אם לא מופעל).</li>
          <li>באותו מקום מחפשים <b>"סיסמאות לאפליקציות"</b> (App passwords), יוצרים סיסמה בשם "ניהול הגן" ומעתיקים את 16 התווים.</li>
          <li>ב-Supabase: הפרויקט claude-hub ← Edge Functions ← <b>Secrets</b>, ומוסיפים:<br>
            <code>GAN_GMAIL_USER</code> = כתובת המייל העסקי<br><code>GAN_GMAIL_APP_PASSWORD</code> = 16 התווים</li>
        </ol></div>
      <label class="check"><input type="checkbox" id="direct" ${p.mail_direct ? 'checked' : ''}> להשתמש בשליחה ישירה</label>
      <div class="actions"><button class="btn" id="save">שמירה</button><button class="btn secondary" id="test">שליחת מייל בדיקה לעצמי</button></div>`,
      (el, close) => {
        $('#save', el).onclick = () => { S.setSetting('prefs', { ...prefs(), mail_direct: $('#direct', el).checked }); close(() => toast('נשמר ✓')); };
        $('#test', el).onclick = async () => {
          const to = biz().email; if (!to) return toast('קודם ממלאים מייל בפרטי העסק');
          toast('שולח…');
          const r = await sendDirectMail(to, 'בדיקה מניהול הגן', 'אם קיבלת את המייל הזה – השליחה הישירה עובדת 💛');
          toast(r.ok ? 'נשלח ✓ – בדקו את תיבת הדואר' : r.error === 'not_configured' ? 'עדיין לא הוגדרו הסודות ב-Supabase (שלב 3)' : 'שגיאה: ' + r.error, 5000);
        };
      });
  }

  // ---------- פעולות ----------
  // ---------- גרסה 5: מיקוד בגן ----------
  const modules = () => ({ babysit: false, ...(S.setting('modules', {}) || {}) });
  const babysitOn = () => !!modules().babysit;
  const notes = () => S.all('gan_notes');
  const waiting = () => S.all('gan_clients').filter(c => c.status === 'waiting').sort((a, b) => a.name.localeCompare(b.name, 'he'));
  const HOL = () => window.GAN_HOL;
  const ganYear = (iso = todayISO()) => HOL() ? HOL().ganYearOf(iso) : null;
  const holidays = () => ((S.setting('holidays', {}) || {}).items || []).slice().sort((a, b) => a.start.localeCompare(b.start));
  const saveHolidays = items => S.setSetting('holidays', { ...(S.setting('holidays', {}) || {}), items });
  const holidayOn = iso => holidays().find(h => h.start <= iso && iso <= (h.end || h.start));
  const holRange = h => h.start === (h.end || h.start) ? `יום ${dayName(h.start)} ${fmtDate(h.start)}` : `${dayName(h.start)} ${fmtDate(h.start).slice(0, 5)} עד ${dayName(h.end)} ${fmtDate(h.end)}`;
  const daysUntil = iso => Math.round((new Date(iso + 'T12:00:00') - new Date(todayISO() + 'T12:00:00')) / 864e5);
  const inDays = n => n === 0 ? 'היום' : n === 1 ? 'מחר' : `בעוד ${n} ימים`;
  // ילדים בגן (קבועים / חד-פעמיים) מכל המשפחות הפעילות
  const ganKids = () => clients().flatMap(c => (c.children || []).filter(k => k.name && k.mode && k.mode !== 'none').map(k => ({ c, k })));
  const parentsList = () => clients().filter(c => c.phone && (c.children || []).some(k => k.mode === 'fixed' || k.mode === 'oneoff'));

  function modulesForm() {
    openSheet(`<h2>🧩 חלקים באפליקציה</h2><form>
      <label class="check"><input type="checkbox" name="babysit" ${babysitOn() ? 'checked' : ''}> שמרטפות, עבודות ועובדות</label>
      <p class="hint">כבוי = האפליקציה מתמקדת רק בגן. שום מידע לא נמחק, ואפשר להדליק שוב בכל רגע.</p>
      <div class="actions"><button class="btn" type="submit">שמירה</button></div></form>`, (el, close) => {
      $('form', el).onsubmit = e => { e.preventDefault(); S.setSetting('modules', { ...modules(), babysit: $('[name=babysit]', el).checked }); close(() => { toast('נשמר ✓'); render(); }); };
    });
  }

  // ---------- לוח חופשים ----------
  views.holidays = () => {
    const y = ganYear(); const all = holidays(); const t = todayISO();
    const list = y ? all.filter(h => (h.end || h.start) >= y.start && h.start <= y.end) : all;
    const row = h => { const past = (h.end || h.start) < t; const n = daysUntil(h.start);
      return `<div class="row" data-act="holiday" data-id="${h.id}" style="${past ? 'opacity:.5' : ''}"><div style="font-size:22px">🏖️</div>
        <div class="main"><div class="title">${esc(h.title)}</div><div class="sub">${holRange(h)}</div></div>
        <div class="end">${!past && n >= 0 && n <= 30 ? `<span class="badge sun">${inDays(n)}</span>` : ''}${holidayOn(t) === h ? '<span class="badge coral">עכשיו</span>' : ''}</div></div>`; };
    return `${y ? `<div class="card gan-sum"><b>שנת הגן ${esc(y.label)}</b><div class="sub">מראש חודש אלול (${fmtDate(y.start)}) עד סוף אב (${fmtDate(y.end)})</div></div>` : ''}
      <div class="list">${list.length ? list.map(row).join('') : '<div class="empty">עוד אין חופשים בשנה הזאת.<br>אפשר להוסיף את החגים בלחיצה אחת ✨</div>'}</div>
      <div class="actions"><button class="btn coral" data-act="holidaySuggest">✨ הוספת חגים לשנה</button><button class="btn" data-act="holiday">+ חופש</button></div>
      <p class="hint">💡 ימי חופש לא משנים את התשלום החודשי. ביום חופש לוח הגן מציג "🏖️ חופש" במקום רשימת הילדים.</p>`;
  };
  function holidayForm(id) {
    const h = id ? holidays().find(x => x.id === id) : { start: todayISO(), end: todayISO() };
    openSheet(`<h2>${id ? 'עריכת חופש' : '🏖️ חופש חדש'}</h2><form>
      <label class="f"><span>שם</span><input name="title" required value="${esc(h.title || '')}" placeholder="למשל: חופשת חנוכה"></label>
      <div class="inline"><label class="f"><span>מתאריך</span><input type="date" name="start" required value="${esc(h.start)}"></label>
        <label class="f"><span>עד תאריך</span><input type="date" name="end" value="${esc(h.end || h.start)}"></label></div>
      <div class="actions"><button class="btn" type="submit">שמירה</button>${id ? '<button type="button" class="btn wa" id="ntf">📣 הודעה להורים</button><button type="button" class="btn danger" id="del">מחיקה</button>' : ''}</div></form>`,
      (el, close) => {
        $('form', el).onsubmit = e => { e.preventDefault(); const f = formData($('form', el)); if (!f.end || f.end < f.start) f.end = f.start;
          const items = holidays().filter(x => x.id !== id); items.push({ ...h, id: id || S.uuid(), title: f.title, start: f.start, end: f.end });
          saveHolidays(items); close(() => { toast('נשמר ✓'); render(); }); };
        if (id) { $('#del', el).onclick = () => { saveHolidays(holidays().filter(x => x.id !== id)); close(() => { toast('נמחק'); render(); }); };
          $('#ntf', el).onclick = () => close(() => holidayNotice(id)); }
      });
  }
  function holidaySuggest() {
    const y = ganYear(); if (!y) return toast('לוח החגים לא נטען');
    const nextY = HOL().ganYearOf(addDays(y.end, 1));
    const build = yy => { const have = new Set(holidays().map(h => h.key).filter(Boolean)); return HOL().suggest(yy).map(s => ({ ...s, have: have.has(s.key) })); };
    let yy = y;
    const draw = el => { const list = build(yy);
      $('#sgList', el).innerHTML = list.map((s, i) => `<label class="check" style="${s.have ? 'opacity:.55' : ''}"><input type="checkbox" data-i="${i}" ${s.have ? 'disabled checked' : s.optional ? '' : 'checked'}>
        <span><b>${esc(s.title)}</b>${s.optional ? ' <small>(לבחירה)</small>' : ''}<br><small class="sub">${holRange(s)}${s.have ? ' · כבר בלוח' : ''}</small></span></label>`).join('');
      return list; };
    openSheet(`<h2>✨ חגים לשנת הגן</h2>
      <div class="seg"><button type="button" class="on" data-y="0">${esc(y.label)}</button><button type="button" data-y="1">${esc(nextY.label)}</button></div>
      <p class="hint">מסמנים את הימים שהגן סגור. אפשר לשנות תאריכים אחר כך.</p>
      <div id="sgList" class="sg-list"></div><div class="actions"><button class="btn" id="sgOk">הוספה ללוח</button></div>`, (el, close) => {
      let list = draw(el);
      $$('[data-y]', el).forEach(b => b.onclick = () => { $$('[data-y]', el).forEach(x => x.classList.toggle('on', x === b)); yy = b.dataset.y === '1' ? nextY : y; list = draw(el); });
      $('#sgOk', el).onclick = () => { const add = $$('[data-i]', el).filter(c => c.checked && !c.disabled).map(c => list[+c.dataset.i]);
        saveHolidays([...holidays(), ...add.map(s => ({ id: S.uuid(), key: s.key, title: s.title, start: s.start, end: s.end }))]);
        close(() => { toast(add.length ? `נוספו ${add.length} חופשים ✓` : 'לא נבחר כלום'); render(); }); };
    });
  }
  function holidayNotice(id) {
    const h = holidays().find(x => x.id === id); if (!h) return;
    const sent = new Set(h.sent || []);
    const back = addDays(h.end || h.start, 1);
    const def = `שלום 👋\nתזכורת: הגן יהיה סגור ב${h.title} – ${holRange(h)}.\nחוזרים לפעילות ביום ${dayName(back)} ${fmtDate(back)}.\n${biz().owner || ''}`.trim();
    const parents = parentsList();
    openSheet(`<h2>📣 הודעה להורים – ${esc(h.title)}</h2>
      <label class="f"><span>ההודעה</span><textarea id="ntxt" rows="6">${esc(h.msg || def)}</textarea></label>
      <button class="btn wa block" id="grp">💬 שליחה לקבוצת ההורים</button>
      <p class="hint">נפתח וואטסאפ ובוחרים את קבוצת ההורים. או שולחים לכל הורה בנפרד:</p>
      <div class="list">${parents.length ? parents.map(c => `<div class="row"><div class="main"><div class="title">${esc(c.name)}</div><div class="sub">${esc(childNames(c))}</div></div>
        <div class="end"><button class="btn wa small" data-p="${c.id}">${sent.has(c.id) ? '✓ נשלח' : 'שליחה'}</button></div></div>`).join('') : '<div class="empty">אין הורים עם מספר טלפון</div>'}</div>`, (el) => {
      const txt = () => $('#ntxt', el).value;
      const keep = extra => saveHolidays(holidays().map(x => x.id === id ? { ...x, msg: txt(), sent: [...new Set([...(x.sent || []), ...extra])] } : x));
      $('#grp', el).onclick = () => { keep([]); sendWhatsApp('', txt()); };
      $$('[data-p]', el).forEach(b => b.onclick = () => { const c = S.get('gan_clients', b.dataset.p); keep([c.id]); b.textContent = '✓ נשלח'; sendWhatsApp(c.phone, txt()); });
    });
  }

  // ---------- ימי הולדת עבריים ----------
  const ADAR = { 'Adar': ['Adar', 'Adar II'], 'Adar I': ['Adar I', 'Adar'], 'Adar II': ['Adar II', 'Adar'] };
  const bdCache = {};
  function nextHebBirthday(birth) {
    const key = birth + '|' + todayISO(); if (bdCache[key] !== undefined) return bdCache[key];
    const b = hparts(birth); const months = ADAR[b.m] || [b.m]; let res = null;
    for (let i = 0; i < 400 && !res; i++) { const iso = addDays(todayISO(), i); const p = hparts(iso);
      if (months.includes(p.m) && (p.d === b.d || (b.d === 30 && p.d === 29 && hparts(addDays(iso, 1)).d === 1)))
        res = { date: iso, age: p.y - b.y, label: `${gematria(p.d)} ב${HEB_M.format(new Date(iso + 'T12:00:00Z'))}` }; }
    return bdCache[key] = res;
  }
  const birthdays = () => ganKids().filter(x => x.k.birth).map(x => ({ ...x, n: nextHebBirthday(x.k.birth) })).filter(x => x.n).sort((a, b) => a.n.date.localeCompare(b.n.date));
  views.birthdays = () => {
    const list = birthdays(); const missing = ganKids().filter(x => !x.k.birth);
    return `<p class="hint">🎂 לפי התאריך העברי. התאריך הלועזי מחושב מחדש כל שנה.</p>
      <div class="list">${list.length ? list.map(x => { const d = daysUntil(x.n.date); return `<div class="row" data-go="#/client/${x.c.id}"><div style="font-size:22px">🎂</div>
        <div class="main"><div class="title">${esc(x.k.name)} <small>· יהיה/תהיה בן/בת ${x.n.age}</small></div><div class="sub">${esc(x.n.label)} · ${dayName(x.n.date)} ${fmtDate(x.n.date)}</div></div>
        <div class="end">${d <= 14 ? `<span class="badge ${d <= 2 ? 'coral' : 'sun'}">${inDays(d)}</span>` : ''}</div></div>`; }).join('') : '<div class="empty">אין עדיין תאריכי לידה</div>'}</div>
      ${missing.length ? `<h3>חסר תאריך לידה</h3><div class="list">${missing.map(x => `<div class="row" data-act="editClient" data-id="${x.c.id}"><div class="main"><div class="title">${esc(x.k.name)}</div><div class="sub">${esc(x.c.name)}</div></div><div class="end">✏️</div></div>`).join('')}</div>` : ''}`;
  };

  // ---------- בריאות ואלרגיות ----------
  views.health = () => {
    const w = ganKids().filter(x => x.k.allergies || x.k.medical);
    return `<div class="list">${w.length ? w.map(x => `<div class="row"><div style="font-size:22px">${x.k.allergies ? '⚠️' : '🩺'}</div>
        <div class="main"><div class="title">${esc(x.k.name)}</div>
          ${x.k.allergies ? `<div class="sub"><b>אלרגיות:</b> ${esc(x.k.allergies)}</div>` : ''}${x.k.medical ? `<div class="sub"><b>בריאות:</b> ${esc(x.k.medical)}</div>` : ''}
          <div class="sub">${esc(x.c.name)}</div></div>
        <div class="end">${x.c.phone ? `<a class="btn secondary small" href="tel:${esc(x.c.phone)}">📞</a>` : ''}</div></div>`).join('') : '<div class="empty">לא נרשמו אלרגיות או הערות בריאות</div>'}</div>
      <h3>טלפונים של כל ההורים</h3>
      <div class="list">${clients().filter(c => (c.children || []).some(k => k.mode && k.mode !== 'none')).map(c => `<div class="row"><div class="main"><div class="title">${esc(c.name)}</div><div class="sub">${esc(childNames(c))}</div></div>
        <div class="end">${c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : '—'}</div></div>`).join('') || '<div class="empty">אין</div>'}</div>
      <p class="hint">את הפרטים מעדכנים בכרטיס המשפחה ← עריכה ← בתיבת הילד/ה.</p>`;
  };

  // ---------- רשימת המתנה ----------
  views.waitlist = () => {
    const list = waiting();
    return `<div class="list">${list.length ? list.map(c => `<div class="row"><div class="avatar">${esc(initials(c.name))}</div>
        <div class="main"><div class="title">${esc(c.name)}</div><div class="sub">${esc([childNames(c), c.phone].filter(Boolean).join(' · '))}</div>${c.notes ? `<div class="sub" style="white-space:pre-wrap">${esc(c.notes)}</div>` : ''}</div>
        <div class="end" style="display:flex;flex-direction:column;gap:4px"><button class="btn small" data-act="waitIn" data-id="${c.id}">✅ לגן</button><button class="btn secondary small" data-act="waitEdit" data-id="${c.id}">✏️</button></div></div>`).join('') : '<div class="empty">אין משפחות ברשימת ההמתנה</div>'}</div>
      <button class="btn block" data-act="waitEdit">+ משפחה להמתנה</button>`;
  };
  function waitForm(id) {
    const c = id ? S.get('gan_clients', id) : {}; const k = (c.children || [])[0] || {};
    openSheet(`<h2>${id ? 'עריכה' : '📝 משפחה להמתנה'}</h2><form>
      <label class="f"><span>שם המשפחה / ההורה</span><input name="name" required value="${esc(c.name || '')}"></label>
      <label class="f"><span>טלפון</span><input name="phone" inputmode="tel" value="${esc(c.phone || '')}"></label>
      <div class="inline"><label class="f"><span>שם הילד/ה</span><input name="kid" value="${esc(k.name || '')}"></label>
        <label class="f"><span>תאריך לידה</span><input type="date" name="birth" value="${esc(k.birth || '')}"></label></div>
      <label class="f"><span>מה מבקשים (ימים, קצר/ארוך, מאיזה תאריך)</span><textarea name="notes">${esc(c.notes || '')}</textarea></label>
      <div class="actions"><button class="btn" type="submit">שמירה</button>${id ? '<button type="button" class="btn danger" id="del">מחיקה</button>' : ''}</div></form>`, (el, close) => {
      $('form', el).onsubmit = e => { e.preventDefault(); const f = formData($('form', el));
        const kids = [...(c.children || [])]; if (f.kid) kids[0] = { ...k, id: k.id || S.uuid(), name: f.kid, birth: f.birth, mode: k.mode || 'none' };
        S.put('gan_clients', { ...c, name: f.name, phone: f.phone, notes: f.notes, status: 'waiting', kind: c.kind || 'once', children: kids.filter(x => x.name), custom_prices: c.custom_prices || [] });
        close(() => { toast('נשמר ✓'); render(); }); };
      if (id) $('#del', el).onclick = () => close(() => confirmSheet(`למחוק את ${c.name} מרשימת ההמתנה?`, 'מחיקה', () => { S.remove('gan_clients', id); render(); }));
    });
  }

  // ---------- הערות יומיות ----------
  const NOTE_CHIPS = ['אכל/ה יפה 🍽️', 'ישן/ה טוב 😴', 'שיחק/ה יפה 🧸', 'היה/תה קצת עייף/ה', 'אכל/ה מעט', 'נפל/ה קלות, הכל בסדר 🩹'];
  function kidNote({ cid, kid, date, charge }) {
    const c = cid ? S.get('gan_clients', cid) : null; date = date || todayISO();
    const today = notes().filter(n => n.child_name === kid && n.date === date).sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
    openSheet(`<h2>📝 ${esc(kid)} · ${dayName(date)} ${fmtDate(date).slice(0, 5)}</h2>
      ${today.length ? `<div class="card">${today.map(n => `<div style="padding:4px 0;border-bottom:1px dashed var(--line)">${esc(n.text)}</div>`).join('')}</div>` : ''}
      <div class="chips">${NOTE_CHIPS.map(t => `<button type="button" class="chip" data-chip="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <label class="f"><span>הערה יומית</span><textarea id="ntext" rows="3" placeholder="מה היה היום?"></textarea></label>
      <div class="actions"><button class="btn" id="save">שמירה</button>${c?.phone ? '<button class="btn wa" id="send">שמירה ושליחה להורים</button>' : ''}</div>
      <div class="actions">${c ? '<button class="btn secondary" id="card">👪 כרטיס המשפחה</button>' : ''}${charge ? '<button class="btn secondary" id="chg">🧾 החיוב החד-פעמי</button>' : ''}</div>`, (el, close) => {
      const ta = $('#ntext', el);
      $$('[data-chip]', el).forEach(b => b.onclick = () => { ta.value = (ta.value ? ta.value.trim() + ', ' : '') + b.dataset.chip; });
      const save = () => { const t = ta.value.trim(); if (!t) { toast('כתבו הערה'); return null; } S.put('gan_notes', { client_id: c?.id || null, child_name: kid, date, text: t }); return t; };
      $('#save', el).onclick = () => { if (save()) close(() => { toast('ההערה נשמרה ✓'); render(); }); };
      if ($('#send', el)) $('#send', el).onclick = () => { const t = save(); if (t) close(() => { render(); sendWhatsApp(c.phone, `${kid} היום (${fmtDate(date).slice(0, 5)}): ${t}`); }); };
      if ($('#card', el)) $('#card', el).onclick = () => close(() => go('#/client/' + c.id));
      if ($('#chg', el)) $('#chg', el).onclick = () => close(() => chargeForm({ id: charge }));
    });
  }

  // ---------- תזכורת תשלום ----------
  function debtReminder(id) {
    const c = S.get('gan_clients', id); const b = balance(id);
    if (!c?.phone) return toast('אין מספר טלפון ללקוח');
    sendWhatsApp(c.phone, `שלום ${c.name} 👋\nתזכורת עדינה: היתרה לתשלום עבור הגן היא ${money(b)}.\nתודה רבה!\n${biz().owner || biz().name || ''}`.trim());
  }

  // ---------- סגירת שנה ופתיחת שנה ----------
  function yearEnd() {
    const y = ganYear(); const nextY = y && HOL() ? HOL().ganYearOf(addDays(y.end, 1)) : null;
    const kids = clients().flatMap(c => fixedKids(c).map(k => ({ c, k })));
    openSheet(`<h2>🎓 סגירת שנה ופתיחת שנה</h2>
      ${y ? `<p class="hint">שנת הגן הנוכחית: <b>${esc(y.label)}</b> (עד סוף אב, ${fmtDate(y.end)}).${nextY ? ` השנה החדשה <b>${esc(nextY.label)}</b> מתחילה בראש חודש אלול, ${fmtDate(nextY.start)}.` : ''}</p>` : ''}
      <p class="hint">💡 כדאי לגבות לפני (עוד ← גיבוי). מסמנים מי ממשיך/ה לשנה הבאה:</p>
      <div class="list">${kids.length ? kids.map(({ c, k }, i) => `<div class="row"><div class="main"><div class="title">${esc(k.name)}</div><div class="sub">${esc(c.name)} · ${kidDays(k).length} ימים ${LEN[k.length] || LEN.short}</div></div>
        <div class="end"><select data-i="${i}"><option value="stay">ממשיך/ה</option><option value="leave">עוזב/ת</option></select></div></div>`).join('') : '<div class="empty">אין ילדים קבועים</div>'}</div>
      <label class="f"><span>העלאת מחירון לשנה החדשה (%)</span><input id="pct" inputmode="decimal" value="0"></label>
      <p class="hint">המחירים בטבלה יעלו באחוז הזה (מעוגל ל-10 ₪), והמחיר של כל ילד/ה שממשיך/ה יחושב מחדש.</p>
      <div class="actions"><button class="btn coral" id="go">פתיחת שנה חדשה</button></div>`, (el, close) => {
      $('#go', el).onclick = () => {
        const pct = num($('#pct', el).value); const f = 1 + pct / 100; const rnd = v => v === '' || v == null ? v : Math.round(num(v) * f / 10) * 10;
        const leave = new Set($$('[data-i]', el).filter(s => s.value === 'leave').map(s => kids[+s.dataset.i].k.id));
        close(() => confirmSheet(`לפתוח שנה חדשה? ${leave.size} ילדים יסומנו "לא בגן"${pct ? ` והמחירון יעלה ב-${pct}%` : ''}.`, 'פתיחת שנה', () => {
          if (pct) { const g = gan(); const rates = { short: {}, long: {} }; Object.keys(g.rates.short).forEach(n => { rates.short[n] = rnd(g.rates.short[n]); rates.long[n] = rnd(g.rates.long[n]); });
            S.setSetting('gan', { ...(S.setting('gan', {}) || {}), rates, oneoff: { short: rnd(g.oneoff.short), long: rnd(g.oneoff.long) } }); }
          clients().forEach(c => { if (!fixedKids(c).length) return;
            const children = (c.children || []).map(k => { if (k.mode !== 'fixed') return k;
              if (leave.has(k.id)) return { ...k, mode: 'none', days: '', price: null };
              const price = k.price_manual ? rnd(k.price) : (rateFor(kidDays(k).length, k.length) || k.price); return { ...k, price }; });
            const row = { ...c, children }; const sum = fixedSum(row);
            if (sum > 0) { row.kind = 'monthly'; row.monthly_amount = sum; } else { row.kind = 'once'; row.monthly_amount = null; }
            S.put('gan_clients', row); });
          S.setSetting('gan_year', { opened: nextY ? nextY.label : '', at: todayISO() });
          toast('השנה החדשה נפתחה ✓'); render();
        }, false));
      };
    });
  }

  function act(a, ds) {
    const id = ds.id;
    switch (a) {
      case 'client': return clientForm();
      case 'editClient': return clientForm(id);
      case 'payment': return paymentForm({ client_id: id || currentClientId() });
      case 'paymentInfo': return receiptSheet(id);
      case 'charge': return chargeForm({ client_id: id || currentClientId() });
      case 'editCharge': return chargeForm({ id });
      case 'doc': return docForm({ client_id: id || currentClientId() });
      case 'quote': return docForm({ client_id: currentClientId(), kind: 'quote' });
      case 'docActions': return docActions(id);
      case 'monthly': return monthlyBilling(ds.m, ds.cycle);
      case 'summary': return monthlySummary(id);
      case 'msg': { const c = id ? S.get('gan_clients', id) : null; if (c) return compose({ client: c, key: 'general' });
        return openSheet(`<h2>הודעה ל…</h2><select id="mc">${clientOptions()}</select><div class="actions"><button class="btn" id="ok">המשך</button></div>`,
          (el, close) => { $('#ok', el).onclick = () => { const cl = S.get('gan_clients', $('#mc', el).value); if (cl) close(() => compose({ client: cl, key: 'general' })); }; }); }
      case 'job': return jobForm({ date: ds.date || (location.hash.match(/d=(\d{4}-\d\d-\d\d)/) || [])[1], client_id: id || currentClientId() });
      case 'oneoff': return oneoffForm({ date: ds.date || (location.hash.match(/d=(\d{4}-\d\d-\d\d)/) || [])[1] });
      case 'ganSettings': return ganSettingsForm();
      case 'modules': return modulesForm();
      case 'holiday': return holidayForm(id);
      case 'holidaySuggest': return holidaySuggest();
      case 'holidayNotice': return holidayNotice(id);
      case 'kidNote': return kidNote({ cid: ds.cid, kid: ds.kid, date: ds.date, charge: ds.charge });
      case 'waitEdit': return waitForm(id);
      case 'waitIn': { const c = S.get('gan_clients', id); S.put('gan_clients', { ...c, status: 'active' }); toast('עבר/ה לגן ✓ – עכשיו בוחרים ימים'); return clientForm(id); }
      case 'debtRemind': return debtReminder(id);
      case 'yearEnd': return yearEnd();
      case 'jobSheet': return jobSheet(id);
      case 'dupWeek': return dupWeek(ds.ws);
      case 'worker': return workerForm();
      case 'editWorker': return workerForm(id);
      case 'workerPay': return workerPayForm(id, ds.pid, num(ds.amount));
      case 'workerMsg': { const w = S.get('gan_workers', id); return compose({ client: { name: w.name }, key: 'general', phone: w.phone, email: '' }); }
      case 'expense': return expenseForm(id);
      case 'annualExport': return annualExport(ds.y);
      case 'backup': return backupSheet();
      case 'mailSettings': return mailSettings();
      case 'editPrice': return priceForm(id);
      case 'sendPriceList': return sendPriceList();
      case 'business': return businessForm();
      case 'messages': return templatesForm('messages');
      case 'docTemplates': return templatesForm('docs');
      case 'waPref': return waPrefForm();
      case 'members': return membersForm();
      case 'import': return importForm();
      case 'export': return exportExcel();
      case 'video': return playVideo(ds.v);
      case 'guideHide': localStorage.setItem('gan_guide_seen', '1'); return render(true);
      case 'greenInvoice': return window.open(GAN_CONFIG.greenInvoiceUrl, '_blank');
      case 'syncNow': S.sync().then(() => { const st = S.status(); toast(st.kind === 'ok' ? 'מסונכרן ✓' : st.kind === 'offline' ? 'אין אינטרנט – יסונכרן אחר כך' : 'שגיאה: ' + (st.error || '')); }); return;
      case 'logout': return confirmSheet('להתנתק?', 'התנתקות', async () => { await S.sb.auth.signOut(); S.resetLocal(); location.hash = ''; location.reload(); });
    }
  }
  function currentClientId() { const m = location.hash.match(/^#\/client\/([\w-]+)/); return m ? m[1] : undefined; }

  // ---------- ניתוב ----------
  const TABS = [['#/', '🏠', 'בית'], ['#/gan', '🧸', 'גן'], ['#/clients', '👪', 'לקוחות'], ['#/money', '💰', 'כסף'], ['#/more', '⚙️', 'עוד']];
  const TITLES = { home: 'ניהול הגן', gan: 'הגן', journal: 'יומן', clients: 'לקוחות', client: 'כרטיס לקוח', money: 'כסף', docs: 'מסמכים', prices: 'מחירון שמרטפות ושירותים', more: 'עוד', guide: 'מדריך וסרטונים', workers: 'עובדות', worker: 'כרטיס עובדת', reports: 'דוחות', holidays: 'לוח חופשים', birthdays: 'ימי הולדת', health: 'בריאות ואלרגיות', waitlist: 'רשימת המתנה' };
  const UNDER_MORE = ['journal', 'guide', 'docs', 'prices', 'workers', 'worker', 'reports'];
  const UNDER_GAN = ['holidays', 'birthdays', 'health', 'waitlist'];
  function parse() {
    const h = location.hash.slice(1) || '/'; const [path, qs] = h.split('?'); const parts = path.split('/').filter(Boolean);
    return { name: parts[0] || 'home', arg: parts[1], q: new URLSearchParams(qs || '') };
  }
  function render(keepFocus) {
    const app = $('#app'); if (!app || app.dataset.mode !== 'main') return;
    const { name, arg, q } = parse(); const v = views[name] || views.home;
    const main = $('main', app);
    const scroll = window.scrollY;
    main.innerHTML = v(q, arg);
    $('#title').textContent = TITLES[name] || 'ניהול הגן';
    $('#back').style.display = ['client', ...UNDER_MORE, ...UNDER_GAN].includes(name) ? '' : 'none';
    $$('nav.tabs a', app).forEach(a => {
      const t = a.getAttribute('href'); const on = t === '#/' ? name === 'home' : t === '#/' + name || (name === 'client' && t === '#/clients') || (UNDER_MORE.includes(name) && t === '#/more') || (UNDER_GAN.includes(name) && t === '#/gan');
      a.classList.toggle('on', on);
    });
    if (name === 'clients') mountClients(main, q);
    if (name === 'more') mountMore(main);
    if (name === 'guide') mountGuide(main, q);
    $$('[data-tab]', main).forEach(b => b.onclick = () => { const p = new URLSearchParams(q); p.set('tab', b.dataset.tab); p.delete('noreceipt'); history.replaceState(null, '', `#/${name}${arg ? '/' + arg : ''}?${p}`); render(); });
    $$('[data-month]', main).forEach(b => b.onclick = () => { const p = new URLSearchParams(q); p.set('m', b.dataset.month); history.replaceState(null, '', `#/${name}${arg ? '/' + arg : ''}?${p}`); render(); });
    $$('[data-year]', main).forEach(b => b.onclick = () => { history.replaceState(null, '', `#/reports?y=${b.dataset.year}`); render(); });
    $$('[data-day]', main).forEach(b => b.onclick = () => { const p = new URLSearchParams(q); p.set('d', b.dataset.day); if (b.dataset.tabto) p.set('tab', b.dataset.tabto); history.replaceState(null, '', `#/${name}?${p}`); render(); });
    $$('[data-dkind]', main).forEach(b => b.onclick = () => { history.replaceState(null, '', `#/docs?kind=${b.dataset.dkind}`); render(); });
    if (keepFocus || render.lastName === name + arg) window.scrollTo(0, scroll); else window.scrollTo(0, 0);
    render.lastName = name + arg;
    renderSync();
  }
  document.addEventListener('click', e => {
    const g = e.target.closest('[data-go]'); const a = e.target.closest('[data-act]');
    if (a && !a.closest('.sheet') && (!g || g.contains(a))) { e.preventDefault(); return act(a.dataset.act, a.dataset); }   // כפתור בתוך שורה גובר על השורה
    if (g) { e.preventDefault(); return go(g.dataset.go); }
  });
  window.addEventListener('hashchange', () => render());

  function shell() {
    const app = $('#app'); app.dataset.mode = 'main';
    app.innerHTML = `<header class="topbar"><button id="back" class="btn secondary small" style="display:none">→</button><img src="icons/icon-192.png" alt=""><h1 id="title">ניהול הגן</h1><div id="sync" class="sync"></div></header>
      <main></main><button class="fab" id="fab" aria-label="הוספה">+</button>
      <nav class="tabs">${TABS.map(([h, i, l]) => `<a href="${h}"><span>${i}</span>${l}</a>`).join('')}</nav>`;
    $('#fab').onclick = plusMenu;
    $('#back').onclick = () => history.length > 1 ? history.back() : go('#/');
    $('#sync').onclick = () => act('syncNow', {});
    render();
  }

  // ---------- כניסה ----------
  function loginView(msg) {
    const app = $('#app'); app.dataset.mode = 'login';
    let mode = 'in';
    app.innerHTML = `<div class="login"><img src="icons/icon-512.png" alt=""><h1>ניהול הגן</h1><p>${esc(biz().name)}</p>
      ${msg ? `<div class="card" style="background:var(--coral-soft)">${msg}</div>` : ''}
      <form><label class="f"><span>מייל</span><input name="email" type="email" autocomplete="email" required></label>
      <label class="f"><span>סיסמה</span><input name="password" type="password" autocomplete="current-password" minlength="6" required></label>
      <button class="btn block" type="submit" id="go">כניסה</button></form>
      <div class="actions"><button class="btn secondary" id="toggle">פעם ראשונה? הרשמה</button><button class="btn secondary" id="forgot">שכחתי סיסמה</button></div></div>`;
    const form = $('form', app);
    $('#toggle').onclick = () => { mode = mode === 'in' ? 'up' : 'in'; $('#go').textContent = mode === 'in' ? 'כניסה' : 'הרשמה'; $('#toggle').textContent = mode === 'in' ? 'פעם ראשונה? הרשמה' : 'כבר רשומים? כניסה'; };
    $('#forgot').onclick = async () => {
      const email = form.email.value.trim(); if (!email) return toast('כתבו קודם את המייל');
      const { error } = await S.sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
      toast(error ? 'שגיאה: ' + error.message : 'נשלח מייל לאיפוס סיסמה', 4000);
    };
    form.onsubmit = async e => {
      e.preventDefault(); $('#go').disabled = true;
      const { email, password } = formData(form);
      const r = mode === 'in' ? await S.sb.auth.signInWithPassword({ email, password })
        : await S.sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
      $('#go').disabled = false;
      if (r.error) return toast(heErr(r.error.message), 4000);
      if (mode === 'up' && !r.data.session) return loginView('נשלח אליך מייל לאישור. לוחצים על הקישור במייל, ואז חוזרים לכאן ונכנסים.');
      start();
    };
  }
  const heErr = m => /Invalid login/i.test(m) ? 'מייל או סיסמה לא נכונים' : /not confirmed/i.test(m) ? 'צריך קודם לאשר את המייל (בדקו את תיבת הדואר)' : /already registered/i.test(m) ? 'המייל כבר רשום – עברו לכניסה' : m;

  function newPasswordView() {
    const app = $('#app'); app.dataset.mode = 'login';
    app.innerHTML = `<div class="login"><img src="icons/icon-512.png" alt=""><h1>סיסמה חדשה</h1><form><label class="f"><span>סיסמה חדשה</span><input name="password" type="password" minlength="6" required></label>
      <button class="btn block" type="submit">שמירה</button></form></div>`;
    $('form', app).onsubmit = async e => { e.preventDefault(); const { error } = await S.sb.auth.updateUser({ password: e.target.password.value }); if (error) return toast(error.message); toast('הסיסמה עודכנה ✓'); start(); };
  }

  async function start() {
    // מצב הדגמה לבדיקות מקומיות בלבד (בלי חשבון ובלי סנכרון)
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && localStorage.getItem('gan_demo')) return shell();
    const s = await S.session();
    if (!s) return loginView();
    if (navigator.onLine) {
      const { data: ok, error } = await S.sb.rpc('gan_is_member');
      if (!error && ok === false) {
        await S.sb.auth.signOut();
        return loginView(`המייל ${esc(s.user.email)} לא מורשה. צריך שמי שכבר נכנס/ת יוסיף אותו ב"עוד ← מי מורשה להיכנס".`);
      }
    }
    shell();
    await S.sync();
    if (!S.setting('business') && S.status().kind === 'ok') {
      S.setSetting('business', D.business); S.setSetting('prefs', D.prefs);
    }
  }

  S.onChange(() => { if ($('#app').dataset.mode === 'main') render(true); });
  S.sb.auth.onAuthStateChange((ev) => { if (ev === 'PASSWORD_RECOVERY') newPasswordView(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  start();
})();
