// holidays.js – חגים מוצעים לשנת גן (מ-א׳ אלול עד סוף אב). ללא תלויות.
// חשוב: "שנה עברית" (heYear) כאן = השנה שמתחילה בתשרי שאחרי האלול שבו נפתחת שנת הגן.
// למשל שנת גן 2026-27 = heYear 5787 (תשפ״ז): 14.8.2026 (א׳ אלול תשפ״ו) עד 3.8.2027 (סוף אב תשפ״ז).
(function () {
  'use strict';
  var fmt = new Intl.DateTimeFormat('en-u-ca-hebrew', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

  // תאריך עברי לתאריך ISO → { y, m, d }; m הוא שם באנגלית: Tishri, Heshvan, Kislev, Tevet, Shevat, Adar I, Adar II, Adar, Nisan, Iyar, Sivan, Tamuz, Av, Elul
  function hebDate(iso) {
    var r = {};
    fmt.formatToParts(new Date(iso + 'T12:00:00Z')).forEach(function (p) { r[p.type] = p.value; });
    return { y: +r.year, m: r.month, d: +r.day };
  }

  function addDays(iso, n) {
    var t = new Date(iso + 'T12:00:00Z');
    t.setUTCDate(t.getUTCDate() + n);
    return t.toISOString().slice(0, 10);
  }
  function dow(iso) { return new Date(iso + 'T12:00:00Z').getUTCDay(); } // 0=ראשון ... 6=שבת

  // מיפוי עברי→לועזי: סורקים את כל ימי השנה העברית פעם אחת ושומרים במטמון
  var cache = {};
  function yearMap(H) {
    if (cache[H]) return cache[H];
    var map = {}, g = H - 3761, iso = g + '-08-25', stop = (g + 1) + '-10-20';
    for (; iso <= stop; iso = addDays(iso, 1)) {
      var h = hebDate(iso);
      if (h.y === H) map[h.m + '|' + h.d] = iso;
    }
    return (cache[H] = map);
  }
  function toG(H, m, d) { return yearMap(H)[m + '|' + d] || null; }
  function isLeap(H) { return !!toG(H, 'Adar II', 1); }

  // גימטריה: 5787 → תשפ״ז (בלי האלפים), 15 → ט״ו, 16 → ט״ז
  function hebLabel(year) {
    var n = year % 1000, s = '';
    var H100 = ['', 'ק', 'ר', 'ש', 'ת'], T = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'], U = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'];
    while (n >= 400) { s += 'ת'; n -= 400; }
    if (n >= 100) { s += H100[Math.floor(n / 100)]; n %= 100; }
    if (n === 15) s += 'טו';
    else if (n === 16) s += 'טז';
    else { s += T[Math.floor(n / 10)] + U[n % 10]; }
    if (!s) return '';
    return s.length === 1 ? s + '׳' : s.slice(0, -1) + '״' + s.slice(-1);
  }

  // טווח שנת הגן לפי heYear (שנת התשרי): מ-א׳ אלול של heYear-1 עד היום שלפני א׳ אלול של heYear
  function ganYearRange(heYear) {
    return {
      start: toG(heYear - 1, 'Elul', 1),
      end: addDays(toG(heYear, 'Elul', 1), -1),
      heYear: heYear,
      label: hebLabel(heYear)
    };
  }

  // שנת הגן שמכילה את התאריך: באלול כבר שייכים לשנה הבאה
  function ganYearOf(iso) {
    var h = hebDate(iso);
    return ganYearRange(h.m === 'Elul' ? h.y + 1 : h.y);
  }

  // רשימת חגים מוצעת. מקבל טווח {start,end} (מ-ganYearOf) או מספר heYear
  function suggest(range) {
    if (typeof range === 'number') range = ganYearRange(range);
    var H = range.heYear || (hebDate(range.start).y + 1), out = [];
    function add(key, title, start, days, optional) {
      if (!start) return;
      var it = { key: key + '-' + H, title: title, start: start, end: addDays(start, (days || 1) - 1) };
      if (optional) it.optional = true;
      out.push(it);
    }
    add('erev-rh', 'ערב ראש השנה', toG(H - 1, 'Elul', 29), 1, true);
    add('rh', 'ראש השנה', toG(H, 'Tishri', 1), 2);
    add('erev-yk', 'ערב יום כיפור', toG(H, 'Tishri', 9), 1, true);
    add('yk', 'יום כיפור', toG(H, 'Tishri', 10));
    add('sukkot', 'סוכות ושמחת תורה', toG(H, 'Tishri', 15), 8);
    add('hanukkah', 'חנוכה', toG(H, 'Kislev', 25), 8); // מוסיפים ימים – כסלו יכול להיות 29 או 30
    add('purim', 'פורים', toG(H, isLeap(H) ? 'Adar II' : 'Adar', 14));
    add('erev-pesach', 'ערב פסח', toG(H, 'Nisan', 14), 1, true);
    add('pesach', 'פסח', toG(H, 'Nisan', 15), 7);
    // יום העצמאות: שישי→חמישי (ד׳ אייר), שבת→חמישי (ג׳ אייר), שני→שלישי (ו׳ אייר)
    var yh = toG(H, 'Iyar', 5);
    if (yh) { var w = dow(yh); yh = w === 5 ? addDays(yh, -1) : w === 6 ? addDays(yh, -2) : w === 1 ? addDays(yh, 1) : yh; }
    add('yh', 'יום העצמאות', yh);
    add('lag', 'ל״ג בעומר', toG(H, 'Iyar', 18));
    add('shavuot', 'שבועות', toG(H, 'Sivan', 6));
    var tb = toG(H, 'Av', 9);
    if (tb && dow(tb) === 6) tb = addDays(tb, 1); // תשעה באב שחל בשבת נדחה לראשון
    add('tisha-bav', 'תשעה באב', tb);
    return out
      .filter(function (x) { return x.start >= range.start && x.start <= range.end; })
      .sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
  }

  var api = { hebDate: hebDate, hebLabel: hebLabel, ganYearOf: ganYearOf, ganYearRange: ganYearRange, suggest: suggest, isLeap: isLeap };
  if (typeof window !== 'undefined') window.GAN_HOL = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
