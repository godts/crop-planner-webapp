/* 하우스 작부달력 — 오프라인 캐시 서비스 워커
 * 한 번 열어 둔 작부달력은 인터넷이 끊겨도 그대로 열립니다.
 * 화면·계산·데이터 코드는 네트워크 우선이라 고친 내용이 바로 반영됩니다.
 * 캐시에 담을 때 content-encoding·content-length 헤더를 뺍니다(Cloudflare brotli 이중 압축 해제 방지).
 */
var VERSION = "2026-12-19d";
var CACHE = "crop-plan-" + VERSION;

var SCOPE = new URL("./", self.location.href).href;
var DOC_URL = SCOPE + "index.html";

var CORE = [
  "./",
  "index.html",
  "app.css",
  "calc.js",
  "app.js",
  "data/app-data.js",
  "manifest.json",
  "icons/favicon-32.png",
  "icons/favicon-64.png",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png"
];

var OFFLINE_HTML =
  '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>하우스 작부달력 — 오프라인</title><style>' +
  'body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;' +
  'background:#f5f8f2;color:#15241b;font-family:"Pretendard","Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif;text-align:center;padding:24px}' +
  'b{font-size:18px}p{margin:0;font-size:14px;line-height:1.7;color:#48604f}button{margin-top:14px;height:44px;padding:0 18px;border:0;border-radius:12px;background:#2b7a4b;color:#fff;font:inherit;font-weight:700}' +
  '</style></head><body><b>인터넷에 연결되어 있지 않습니다</b>' +
  "<p>한 번 열었던 작부달력은 인터넷 없이도 열립니다.<br>연결을 확인한 뒤 다시 열어 주세요.</p>" +
  '<button onclick="location.reload()">다시 시도</button></body></html>';

function cachePut(cache, key, response) {
  if (!response || !response.ok || response.type !== "basic") return Promise.resolve();
  return response.clone().blob().then(function (body) {
    var headers = new Headers();
    response.headers.forEach(function (value, name) {
      var n = String(name).toLowerCase();
      if (n === "content-encoding" || n === "content-length") return;
      headers.set(name, value);
    });
    return cache.put(key, new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: headers
    }));
  }).catch(function () {});
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return Promise.all(CORE.map(function (url) {
        return fetch(new Request(url, { cache: "reload" })).then(function (response) {
          return cachePut(cache, url, response);
        }).catch(function () {});
      }));
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE && k.indexOf("crop-plan-") === 0) return caches.delete(k);
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener("message", function (event) {
  var data = event.data || {};
  if (data.type === "SKIP_WAITING") self.skipWaiting();
  if (data.type === "VERSION" && event.source) {
    event.source.postMessage({ type: "VERSION", version: VERSION });
  }
});

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;
  var url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.slice(-6) === "/sw.js") return;

  var isDoc = request.mode === "navigate";
  var p = url.pathname;
  var isCode = isDoc || p === "/" || p.slice(-5) === ".html" ||
    p.slice(-3) === ".js" || p.slice(-5) === ".json" || p.slice(-4) === ".css";

  if (isCode) event.respondWith(networkFirst(request, isDoc).catch(function () {
    return offlineFallback(isDoc, request);
  }));
  else event.respondWith(cacheFirst(event, request).catch(function () {
    return new Response("", { status: 504 });
  }));
});

function networkFirst(request, isDoc) {
  var key = isDoc ? DOC_URL : request;
  return fetch(request).then(function (response) {
    if (response && response.ok) {
      caches.open(CACHE).then(function (cache) { cachePut(cache, key, response); }).catch(function () {});
    }
    return response;
  }).catch(function () {
    return offlineFallback(isDoc, request);
  });
}

function offlineFallback(isDoc, request) {
  var key = isDoc ? DOC_URL : request;
  return caches.open(CACHE).then(function (cache) {
    return cache.match(key, { ignoreSearch: true }).then(function (hit) {
      if (hit) return hit;
      if (!isDoc) return new Response("", { status: 503 });
      return cache.match(DOC_URL).then(function (doc) {
        return doc || cache.match(SCOPE).then(function (root) {
          return root || new Response(OFFLINE_HTML, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
        });
      });
    });
  });
}

function cacheFirst(event, request) {
  return caches.open(CACHE).then(function (cache) {
    return cache.match(request, { ignoreSearch: true }).then(function (hit) {
      if (hit) return hit;
      return fetch(request).then(function (response) {
        if (response && response.ok) cachePut(cache, request, response);
        return response;
      });
    });
  });
}
