// שומר את קבצי האפליקציה בטלפון כדי שתיפתח גם בלי אינטרנט.
const VERSION = 'gan-v5.0.0';
const FILES = ['./', 'index.html', 'app.css', 'app.js', 'guide.js', 'holidays.js', 'store.js', 'defaults.js', 'config.js', 'vendor/supabase.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'view.html', 'view.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname.endsWith('supabase.co')) return; // נתונים – תמיד מהרשת
  if (url.pathname.includes('/videos/')) return; // סרטונים – ישירות מהרשת (תמיכה בבקשות Range)
  // קבצי האפליקציה: קודם רשת (כדי לקבל עדכונים), ואם אין אינטרנט – מהמטמון
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok && (url.origin === location.origin || url.hostname.includes('fonts.g'))) {
        const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: url.origin === location.origin && !url.pathname.endsWith('view.html') }).then(r => r || caches.match('index.html')))
  );
});
