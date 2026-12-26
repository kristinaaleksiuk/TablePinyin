// Сервис-воркер: хранит приложение и записи на устройстве для работы без интернета.
// Если измените index.html и хотите, чтобы все получили новую версию сразу, увеличьте номер V.
const V = "pinyin-v6";      // меняйте номер, когда обновляете index.html
const AUD = "pinyin-audio"; // записи хранятся отдельно и не удаляются при смене V
const CORE = ["./", "index.html", "manifest.webmanifest", "icon-192.png?v=2", "icon-512.png?v=2"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== V && k !== AUD).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Браузер запрашивает аудио по частям (Range): отдаём нужный кусок из сохранённого файла.
async function ranged(req, res) {
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get("range"));
  const buf = await res.arrayBuffer(), n = buf.byteLength;
  let s = m[1] ? +m[1] : 0, e = m[2] ? +m[2] : n - 1;
  if (!m[1] && m[2]) { s = n - +m[2]; e = n - 1; }
  e = Math.min(e, n - 1);
  return new Response(buf.slice(s, e + 1), {
    status: 206,
    headers: {
      "Content-Type": res.headers.get("Content-Type") || "audio/mpeg",
      "Content-Range": "bytes " + s + "-" + e + "/" + n,
      "Content-Length": e - s + 1
    }
  });
}

self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  const isAudio = url.pathname.endsWith(".mp3");

  e.respondWith((async () => {
    const cache = await caches.open(isAudio ? AUD : V);
    const cached = await cache.match(url.href);

    if (isAudio) {
      // Записи: сначала из памяти устройства, иначе из сети (и сохраняем).
      let res = cached;
      if (!res) {
        try {
          res = await fetch(url.href);
          if (res.ok) cache.put(url.href, res.clone());
        } catch (_) {
          return new Response("", { status: 504 });
        }
      }
      return req.headers.has("range") && res.ok ? ranged(req, res) : res;
    }

    // Страницы и остальное: показываем сохранённое сразу, а в фоне обновляем.
    const refresh = fetch(req).then(r => { if (r.ok) cache.put(url.href, r.clone()); return r; }).catch(() => null);
    if (cached) { e.waitUntil(refresh); return cached; }
    return (await refresh) || (await cache.match("index.html")) || new Response("Нет сети", { status: 503 });
  })());
});
