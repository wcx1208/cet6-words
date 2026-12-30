// 此行由 node scripts/pwa.mjs 根据静态文件和本脚本生成。
const BUILD = {"version":"225e2f166672249d4d50858e04b6d9f0584a2e0f309c19a4876eef1d920862fe","hashes":{"index.html":"f30c6788099aa9a6a6da1cf963de4f6ec67f55d0c3354352c66e0aa979c9b20a","data.js":"86bca588d7d34cca1c6368e60c88477108b8a9ce0680e103090664223833e8bc","manifest.webmanifest":"694cc19a595df65171d96e2b66e3fe62494ac93edbcf25bd0254b4a6dc14d6f9","icon-192.png":"4dbb2a7d9bdb8514f1f034e79ff6efe8401de4d0a3f7bb9990edea5d02adaad4","icon-512.png":"fb5eb1925b894913767fb0758b2a142e0921c70cf8105a3924e6a7e253e12fd8"}};

const scope = self.registration.scope;
const prefix = "cet6-words:shell:" + encodeURIComponent(scope) + ":";
const cacheName = prefix + BUILD.version;
const resources = new Map(Object.keys(BUILD.hashes).map(name => [new URL(name, scope).href, name]));
const indexURL = new URL("index.html", scope).href;

async function verified(url) {
  const name = resources.get(url);
  const response = await fetch(url, { cache: "no-store", redirect: "error" });
  if (response.status !== 200) throw new Error("资源下载失败 " + name);
  // Windows 工作树与 Pages 上的文本换行可能不同，二进制文件按原字节校验。
  const copy = response.clone();
  const bytes = name.endsWith(".png") ? await copy.arrayBuffer()
    : new TextEncoder().encode((await copy.text()).replace(/\r\n/g, "\n"));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(digest, b => b.toString(16).padStart(2, "0")).join("");
  if (hex !== BUILD.hashes[name]) throw new Error("资源版本不一致 " + name);
  return response;
}

async function installShell() {
  const entries = await Promise.all([...resources.keys()].map(async url => [url, await verified(url)]));
  // 新版本使用独立缓存。安装失败时旧工作线程继续提供完整旧版本。
  // 同版本脚本只有换行差异也可能触发安装，回滚时不能删掉正在使用的缓存。
  const existed = await caches.has(cacheName);
  const cache = await caches.open(cacheName);
  try {
    for (const [url, response] of entries) await cache.put(url, response);
  } catch (error) {
    if (!existed) await caches.delete(cacheName);
    throw error;
  }
}

self.addEventListener("install", event => event.waitUntil(installShell()));

// 让浏览器等待上一版页面全部退出，避免正在学习的页面切换词库。
self.addEventListener("activate", event => event.waitUntil((async () => {
  const keys = await caches.keys();
  const old = keys.filter(key => key !== cacheName && key.startsWith(prefix)
    && /^[a-f0-9]{64}$/.test(key.slice(prefix.length)));
  await Promise.allSettled(old.map(key => caches.delete(key)));
  await self.clients.claim();
})()));

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || request.headers.has("range")) return;
  const url = new URL(request.url);
  if (request.mode === "navigate") url.search = "";
  const key = url.href === scope ? indexURL : url.href;
  if (!resources.has(key)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const hit = await cache.match(key, { ignoreVary: true });
    if (hit) return hit;
    // 缓存被部分驱逐时只补回同版本文件。
    const response = await verified(key);
    try { await cache.put(key, response.clone()); } catch {}
    return response;
  })());
});

self.addEventListener("message", event => {
  if (event.data !== "check-shell" || !event.ports[0]) return;
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    const keys = new Set((await cache.keys()).map(req => req.url));
    event.ports[0].postMessage([...resources.keys()].every(url => keys.has(url)));
  })());
});
