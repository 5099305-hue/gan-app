// דף ציבורי שהלקוח רואה בקישור: מסמך, הצעת מחיר או טופס פרטי ילד. אין בו גישה לשאר הנתונים.
(function () {
  const C = window.GAN_CONFIG;
  const el = document.getElementById('doc');
  const q = new URLSearchParams(location.search);
  const t = q.get('t') || '';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => (Math.round((+n || 0) * 100) / 100).toLocaleString('he-IL') + ' ₪';
  const rpc = (fn, body) => fetch(`${C.supabaseUrl}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: { apikey: C.supabaseKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).then(r => r.ok ? r.json() : Promise.reject(new Error('שגיאה ' + r.status)));

  function header(d) {
    const b = d.business || {};
    return `<header><img src="icons/icon-192.png" alt=""><div><h1>${esc(b.name || '')}</h1>
      <div class="sub">${[b.osek ? 'עוסק פטור ' + b.osek : '', b.phone, b.email].filter(Boolean).map(esc).join(' · ')}</div></div></header>`;
  }

  function childForm(d) {
    const kids = (d.children && d.children.length) ? d.children : [{}];
    const kidHtml = (k = {}) => `<div class="child-box"><div class="inline"><label class="f"><span>שם הילד/ה</span><input data-f="name" required value="${esc(k.name)}"></label>
      <label class="f"><span>תאריך לידה</span><input data-f="birth" type="date" value="${esc(k.birth)}"></label></div>
      <label class="f"><span>אלרגיות</span><input data-f="allergies" value="${esc(k.allergies)}" placeholder="אין / פירוט"></label>
      <label class="f"><span>תרופות / מידע רפואי</span><input data-f="medical" value="${esc(k.medical)}"></label>
      <label class="f"><span>דברים שחשוב שנדע (הרגלים, אוכל, שינה)</span><input data-f="notes" value="${esc(k.notes)}"></label></div>`;
    return `<form id="cf"><h2>פרטי הילדים</h2><div id="kids">${kids.map(kidHtml).join('')}</div>
      <button type="button" class="btn secondary small" id="add">+ ילד נוסף</button>
      <h2>פרטי קשר</h2>
      <label class="f"><span>טלפון</span><input name="phone" inputmode="tel"></label>
      <label class="f"><span>מייל</span><input name="email" type="email"></label>
      <label class="f"><span>כתובת</span><input name="address"></label>
      <label class="f"><span>איש קשר לחירום (שם וטלפון)</span><input name="emergency" required></label>
      <button class="btn block" type="submit" id="send">שליחה</button></form>`;
  }

  async function load() {
    if (t.length < 16) { el.innerHTML = '<div class="empty">הקישור לא תקין</div>'; return; }
    let d;
    try { d = await rpc('gan_get_doc', { p_token: t }); } catch (e) { el.innerHTML = '<div class="empty">לא הצלחנו לטעון את המסמך. נסו שוב מאוחר יותר.</div>'; return; }
    if (!d) { el.innerHTML = '<div class="empty">המסמך לא נמצא או שהוסר</div>'; return; }
    document.title = d.title || 'מסמך';
    const items = Array.isArray(d.items) ? d.items : [];
    const [intro, footer = ''] = String(d.body || '').split(/\n+---\n+/);
    const date = d.created_at ? new Date(d.created_at).toLocaleDateString('he-IL') : '';
    el.innerHTML = header(d) + `<h2 style="margin-top:0">${esc(d.title || '')}</h2><div class="sub" style="color:var(--muted);margin-bottom:12px">${esc(date)}</div>
      <div class="body">${esc(d.kind === 'quote' ? intro : d.body)}</div>
      ${d.kind === 'quote' && items.length ? `<table><thead><tr><th>תיאור</th><th>כמות</th><th>מחיר</th><th>סה״כ</th></tr></thead><tbody>
        ${items.map(i => `<tr><td>${esc(i.desc)}</td><td>${esc(i.qty)}</td><td>${money(i.price)}</td><td>${money(i.qty * i.price)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="3">סה״כ</td><td>${money(d.total)}</td></tr></tfoot></table>
        <div class="body">${esc(footer)}</div>` : ''}
      ${d.kind === 'child_form' ? (d.form_received ? '<div class="card noprint" style="margin-top:16px">✓ הטופס כבר נשלח. תודה! אם צריך לעדכן – אפשר לשלוח שוב.</div>' : '') + childForm(d) : ''}
      <div class="noprint actions"><button class="btn secondary" onclick="window.print()">🖨️ הדפסה / שמירה כ-PDF</button></div>
      <footer>${esc((d.business || {}).name || '')}</footer>`;
    if (d.kind === 'child_form') mountForm(d);
    if (q.get('print') === '1') setTimeout(() => window.print(), 600);
  }

  function mountForm() {
    const form = document.getElementById('cf');
    document.getElementById('add').onclick = () => {
      const box = form.querySelector('.child-box').cloneNode(true);
      box.querySelectorAll('input').forEach(i => i.value = '');
      document.getElementById('kids').appendChild(box);
    };
    form.onsubmit = async e => {
      e.preventDefault();
      const children = [...form.querySelectorAll('.child-box')].map(b => { const o = {}; b.querySelectorAll('[data-f]').forEach(i => o[i.dataset.f] = i.value.trim()); return o; }).filter(k => k.name);
      const data = { children, phone: form.phone.value.trim(), email: form.email.value.trim(), address: form.address.value.trim(), emergency: form.emergency.value.trim() };
      const btn = document.getElementById('send'); btn.disabled = true; btn.textContent = 'שולח…';
      try {
        const ok = await rpc('gan_submit_child_form', { p_token: t, p_data: data });
        if (!ok) throw new Error();
        form.outerHTML = '<div class="card" style="background:var(--mint-soft);font-size:18px;text-align:center">✓ הפרטים נשלחו. תודה רבה! 💛</div>';
      } catch { btn.disabled = false; btn.textContent = 'שליחה'; alert('השליחה לא הצליחה. בדקו את החיבור ונסו שוב.'); }
    };
  }
  load();
})();
