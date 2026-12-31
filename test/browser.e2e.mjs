import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { buildWorker, readShell } from "../scripts/pwa.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "E:/tools/browser-tools/node_modules/playwright");
const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const shell = readShell();
const worker = readFileSync(new URL("../docs/sw.js", import.meta.url), "utf8");
assert.equal(worker.replace(/\r\n/g, "\n"), buildWorker(shell), "先执行 node scripts/pwa.mjs 更新版本");
for (const [name, bytes] of Object.entries(shell)) {
  const changed = { ...shell, [name]: Buffer.concat([bytes, Buffer.from("!")]) };
  assert.notEqual(buildWorker(shell), buildWorker(changed), "版本未覆盖 " + name);
}
const root = "/cet6-words/";
const types = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8",
  webmanifest: "application/manifest+json", png: "image/png" };
let files = { ...shell, "sw.js": worker };
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  res.setHeader("Cache-Control", "no-store");
  if (path === "/other/") {
    res.setHeader("Content-Type", "text/html");
    return res.end("<title>Other app</title>");
  }
  const key = path.slice(root.length) || "index.html";
  if (!path.startsWith(root) || !Object.hasOwn(files, key)) {
    res.writeHead(404).end();
    return;
  }
  if (!files[key]) return res.writeHead(503).end();
  res.setHeader("Content-Type", types[key.split(".").pop()]);
  res.end(files[key]);
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const entry = origin + root;
const errors = [];
let browser;

async function isolated(width, height, fileMode = false) {
  const ctx = await browser.newContext({
    viewport: { width, height }, isMobile: true, hasTouch: true, colorScheme: "light",
    timezoneId: "Asia/Shanghai", reducedMotion: "reduce", locale: "zh-CN",
  });
  ctx.setDefaultTimeout(8000);
  ctx.on("page", p => p.on("pageerror", e => errors.push(e.message)));
  await ctx.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || (fileMode && url.protocol === "file:")) return route.continue();
    errors.push("unexpected request: " + url.origin);
    return route.abort();
  });
  await ctx.addInitScript(({ root, fileMode }) => {
    if (!(fileMode && location.protocol === "file:") && !location.pathname.startsWith(root)) return;
    if (!localStorage.getItem("cfg")) {
      localStorage.setItem("cfg", JSON.stringify({
        auto: false, daily: 8, quizAuto: false, onlineAudio: false, sfx: false,
      }));
    }
    window.spoken = [];
    window.clips = [];
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    Object.defineProperty(window, "speechSynthesis", { value: {
      getVoices: () => [
        { lang: "en-US", localService: false }, { lang: "en-GB", localService: true },
      ],
      cancel() {}, speak(utterance) { spoken.push(utterance); },
    } });
    window.Audio = class {
      constructor(src) { this.src = src; clips.push(this); }
      play() { return new Promise((_, reject) => { this.reject = reject; }); }
      pause() { this.paused = true; }
    };
  }, { root, fileMode });
  return ctx;
}

async function layout(page, label) {
  const problems = await page.evaluate(() => {
    const issues = [];
    if (document.documentElement.scrollWidth > innerWidth) issues.push("page overflow");
    for (const el of document.querySelectorAll(
      ".home-layout,.mode-dock,.study-meta,.study-hud,.seg-pbar,.word-card,.grade-bar,.grade-btn,.hud-btn,#shell-status,.resume-actions,.mask-mode-bar,.score-diag-box,.score-preset-row,.score-custom-panel,.score-axis-wrap"
    )) {
      if (!el.offsetWidth) continue;
      const r = el.getBoundingClientRect();
      if (el.scrollWidth > el.clientWidth + 2 || r.left < -1 || r.right > innerWidth + 1) {
        issues.push(el.className + " overflow");
      }
      if (el.matches(".grade-btn,.hud-btn") && (r.height < 40 || r.width < 40 || r.bottom > innerHeight + 1)) {
        issues.push(el.className + " target");
      }
    }
    for (const btn of document.querySelectorAll("button")) {
      if (btn.offsetWidth && !(btn.innerText.trim() || btn.getAttribute("aria-label") || btn.title)) {
        issues.push("unnamed button: " + btn.className);
      }
    }
    return issues;
  });
  assert.deepEqual(problems, [], label);
}

async function ui(width, height) {
  const ctx = await isolated(width, height);
  try {
    const p = await ctx.newPage();
    await p.goto(entry);
    await p.waitForFunction(() => !!navigator.serviceWorker.controller);
    await layout(p, width + " home");
    const theme = p.locator("#theme-quick");
    await theme.tap();
    await theme.tap();
    assert.match(await theme.getAttribute("aria-label"), /深色/);
    assert.equal(await p.locator("html").evaluate(el => getComputedStyle(el).colorScheme), "dark");
    assert.equal(await p.locator("#theme-color").getAttribute("content"), "#101016");
    await p.getByRole("button", { name: "偏好" }).tap();
    await p.getByRole("status").filter({ hasText: "可断网重开" }).waitFor();
    await layout(p, width + " settings");
    await p.getByRole("button", { name: "诊断" }).tap();
    await p.locator("#score-preset-425").tap();
    assert.equal(await p.locator("#stat-score-title-num").textContent(), "425");
    await p.locator("#score-preset-600").tap();
    assert.equal(await p.locator("#stat-score-title-num").textContent(), "600");
    await p.locator("#score-custom-toggle").tap();
    await p.locator("#stat-target-input").fill("580");
    await p.locator("#stat-target-input").dispatchEvent("change");
    assert.equal(await p.locator("#stat-score-title-num").textContent(), "580");
    await p.locator("#score-preset-550").tap();
    await p.locator("#score-custom-toggle").tap();
    await layout(p, width + " stat");
    await p.getByRole("button", { name: "今日", exact: true }).tap();
    const card = p.getByRole("radio", { name: "认词" });
    await card.tap();
    assert.equal(await card.getAttribute("aria-checked"), "true");
    await p.getByRole("button", { name: /开始今日背词/ }).tap();
    const grade = p.locator(".grade-btn.g-ok");
    const progress = p.getByRole("progressbar", { name: "本轮已完成" });
    const current = () => p.evaluate(() => Q[qi].w);
    const first = await current();
    await p.getByRole("button", { name: "收藏生词" }).press("Enter");
    assert.equal(await p.locator(".star-btn").getAttribute("aria-pressed"), "true");
    assert(await grade.isDisabled());
    const speak = p.getByRole("button", { name: "朗读单词", exact: true });
    await speak.tap();
    await speak.tap();
    assert(await p.evaluate(() => {
      spoken[0].onerror();
      return spoken.length === 2 && spoken[1].voice.localService && !clips.length
        && document.querySelector(".audio-pill").classList.contains("is-playing");
    }));
    await p.locator(".tap-reveal-btn").tap();
    await layout(p, width + " card");
    await grade.tap();
    assert.equal(await progress.getAttribute("aria-valuenow"), "1");
    await p.getByRole("button", { name: "回退上一个单词" }).tap();
    assert.equal(await current(), first);
    assert.equal(await progress.getAttribute("aria-valuenow"), "0");
    assert.equal(await p.evaluate(() => todayNewCount()), 0);
    await p.locator(".grade-btn.g-bad").tap();

    const mode = p.getByRole("button", { name: /切换练习题型/ });
    await mode.tap();
    await layout(p, width + " quiz");
    const answer = await p.evaluate(() => Q[qi].m);
    const options = p.locator(".quiz-opt");
    assert.equal(await options.count(), 4);
    const index = await options.evaluateAll((els, m) => els.findIndex(el => el.lastElementChild.textContent === m), answer);
    assert(index >= 0);
    await options.nth(index).tap();
    await p.getByRole("button", { name: /正确答案/ }).waitFor();
    await grade.tap();

    for (const kind of ["拼写", "听音"]) {
      await mode.tap();
      const field = p.getByRole("textbox", { name: "单词拼写输入框" });
      assert((await field.getAttribute("placeholder")).includes(kind));
      const word = await current();
      if (kind === "听音") {
        await p.getByRole("button", { name: "播放单词发音" }).tap();
        assert.equal(await p.evaluate(() => spoken.at(-1).text), word);
      }
      await field.fill(word);
      await p.getByRole("button", { name: "核对", exact: true }).tap();
      assert(await field.evaluate(e => e.classList.contains("right")));
      await layout(p, width + kind);
      await grade.tap();
    }
    assert.equal(await progress.getAttribute("aria-valuenow"), "4");
    const next = await current();
    await p.getByRole("button", { name: "暂停或结算退出" }).tap();
    await p.getByRole("button", { name: /暂停，稍后继续/ }).tap();
    await layout(p, width + " resume");
    const tomorrow = await p.evaluate(() => Date.now() + 86400000);
    await p.clock.setFixedTime(new Date(tomorrow));
    await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await p.reload();
    await p.getByRole("button", { name: /继续上次进度/ }).tap();
    assert.equal(await current(), next);
    assert.deepEqual(await p.evaluate(() => [mode, qi, relearnSet.size, todayNewCount(), WORD_LIST.length]),
      ["dict", 4, 1, 0, 6081]);
    // 直接调用播放器以模拟已取消的网络 Promise 比下一个请求更晚失败。所有语音均为桩。
    assert(await p.evaluate(async () => {
      CFG.onlineAudio = true;
      const before = spoken.length;
      playTts("abandon");
      play("ability");
      clips[0].reject(new Error("cancelled"));
      await Promise.resolve();
      const ok = clips[0].paused && !clips[1].paused && spoken.length === before;
      stopAudio();
      return ok;
    }));
    console.log("PASS UI", width, height, "四题型、主题、撤销、跨天续学、模拟语音");
  } finally { await ctx.close(); }
}
async function waitForUpdate(page, expected) {
  const state = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("更新未完成")), 12000);
      reg.addEventListener("updatefound", () => {
        const sw = reg.installing;
        sw.addEventListener("statechange", () => {
          if (["installed", "redundant", "activated"].includes(sw.state)) {
            clearTimeout(timeout);
            resolve(sw.state);
          }
        });
      }, { once: true });
      reg.update().catch(reject);
    });
  });
  assert.equal(state, expected);
}

async function pwa() {
  const ctx = await isolated(390, 844);
  try {
    // 同源不同路径的旁观者窗口不应受当前应用控制。
    const observer = await ctx.newPage();
    await observer.goto(origin + "/other/");
    const prefix = "cet6-words:shell:" + encodeURIComponent(entry) + ":";
    const neighbors = ["other-app", prefix + "unrelated",
      "cet6-words:shell:" + encodeURIComponent(origin + "/other/") + ":" + "a".repeat(64)];
    await observer.evaluate(async names => {
      for (const name of names) {
        const cache = await caches.open(name);
        await cache.put("/other/keep", new Response("sentinel"));
      }
    }, neighbors);
    const ownKeys = () => observer.evaluate(async prefix => (await caches.keys()).filter(k =>
      k.startsWith(prefix) && /^[0-9a-f]{64}$/.test(k.slice(prefix.length))), prefix);
    const checkNeighbors = async () => {
      assert(await observer.evaluate(async names => {
        if (navigator.serviceWorker.controller) return false;
        for (const name of names) {
          const hit = await caches.match("/other/keep", { cacheName: name });
          if (!hit || await hit.text() !== "sentinel") return false;
        }
        return true;
      }, neighbors));
    };
    let page = await ctx.newPage();
    await page.goto(entry);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const cdp = await ctx.newCDPSession(page);
    const parsed = await cdp.send("Page.getAppManifest");
    assert.equal(parsed.url, entry + "manifest.webmanifest");
    assert.deepEqual(parsed.errors, []);
    const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
    // newContext 使用临时无痕配置，Chrome 会禁止实际安装。
    assert.deepEqual(installabilityErrors.filter(e => e.errorId !== "in-incognito"), []);
    console.log("Chrome 安装检查", installabilityErrors.map(e => e.errorId));
    await cdp.detach();
    const manifest = await page.evaluate(async () => {
      const link = document.querySelector("link[rel=manifest]");
      const data = await (await fetch(link.href)).json();
      const reg = await navigator.serviceWorker.getRegistration();
      const icons = await Promise.all(data.icons.map(async icon => {
        const image = new Image();
        image.src = new URL(icon.src, link.href);
        await image.decode();
        return image.naturalWidth + "x" + image.naturalHeight;
      }));
      return [reg.scope, reg.active.scriptURL, ...["id", "scope", "start_url"].map(k =>
        new URL(data[k], link.href).href), data.display, icons];
    });
    assert.deepEqual(manifest, [entry, entry + "sw.js", entry, entry, entry, "standalone",
      ["192x192", "512x512", "512x512"]]);
    const [v1] = await ownKeys();
    assert(v1 && worker.includes(v1.slice(prefix.length)));
    assert.deepEqual(await page.evaluate(async name => (await (await caches.open(name)).keys())
      .map(r => r.url).sort(), v1), Object.keys(shell).map(k => entry + k).sort());
    await checkNeighbors();
    await page.getByRole("radio", { name: "认词" }).tap();
    await page.getByRole("button", { name: /开始今日背词/ }).tap();
    await page.locator(".tap-reveal-btn").tap();
    await page.locator(".grade-btn.g-ok").tap();
    const next = await page.evaluate(() => Q[qi].w);
    await page.close();

    async function reopen(path, version) {
      const p = await ctx.newPage();
      const result = await p.goto(entry + path);
      assert(result.fromServiceWorker(), "离线导航必须由 Service Worker 返回");
      assert.deepEqual(await p.evaluate(() => [
        navigator.onLine, WORD_LIST.length, window.qaVersion || 1, document.title,
      ]), [false, 6081, version, version === 1 ? "我的六级单词" : "QA v2"]);
      await p.getByRole("button", { name: /继续上次进度/ }).tap();
      assert.deepEqual(await p.evaluate(() => [qi, Q[qi].w]), [1, next]);
      return p;
    }
    // 离线测试同时关闭静态资源供应，防止浏览器自动化的网络模拟遗漏工作线程。
    files = {};
    await ctx.setOffline(true);
    page = await reopen("?source=pwa", 1);
    await page.waitForFunction(() => shellStatus.includes("可断网重开"));
    await ctx.setOffline(false);
    console.log("PASS PWA 目录、清单、图标、关闭页面后断网重开和续学");

    // 模拟下一次 Pages 发布，内存中同时改变入口和词库脚本，不写入项目。
    const v2 = { ...shell,
      "index.html": Buffer.from(shell["index.html"].toString().replace("<title>我的六级单词", "<title>QA v2")),
      "data.js": Buffer.concat([shell["data.js"], Buffer.from("\nwindow.qaVersion = 2;\n")]),
    };
    const newWorker = buildWorker(v2);
    const brokenWrite = buildWorker(v2, worker + `
const put = Cache.prototype.put;
Cache.prototype.put = function(url, response) {
  if (String(url).endsWith("/data.js")) return Promise.reject(new Error("simulated quota"));
  return put.call(this, url, response);
};
`);
    for (const [reason, overrides] of [
      ["503", { "data.js": null }],
      ["HTTP 200 旧词库", { "data.js": shell["data.js"] }],
      ["写入中断", { "sw.js": brokenWrite }],
    ]) {
      files = { ...v2, "sw.js": newWorker, ...overrides };
      await waitForUpdate(page, "redundant");
      assert.deepEqual(await ownKeys(), [v1], reason);
      await ctx.setOffline(true);
      const retained = await reopen("index.html?retry", 1);
      await retained.close();
      await ctx.setOffline(false);
      console.log("PASS 更新失败保留旧版", reason);
    }

    files = { ...v2, "sw.js": newWorker };
    await waitForUpdate(page, "installed");
    files = {};
    assert.equal((await ownKeys()).length, 2);
    await page.waitForFunction(() => shellStatus.includes("更新已就绪"));
    await ctx.setOffline(true);
    const during = await reopen("", 1);
    await during.close();
    // 先绑定新 worker 的状态事件，不能把仍在运行的旧 active 当作新版。
    await observer.evaluate(async entry => {
      const reg = await navigator.serviceWorker.getRegistration(entry);
      const candidate = reg.waiting;
      if (!candidate) throw new Error("新版本未进入等待状态");
      candidate.addEventListener("statechange", () => { window.candidateState = candidate.state; });
    }, entry);
    await page.close();
    await observer.waitForFunction(() => window.candidateState === "activated");
    const [active] = await ownKeys();
    assert(active && active !== v1 && newWorker.includes(active.slice(prefix.length)));
    assert.deepEqual(await ownKeys(), [active]);
    const latest = await reopen("", 2);
    await checkNeighbors();
    await latest.close();
    console.log("PASS 旧页面退出后原子切换，新版离线重开，同源其他缓存完好");
  } finally {
    files = { ...shell, "sw.js": worker };
    await ctx.close();
  }
}

async function interruptedReview() {
  const ctx = await isolated(360, 640);
  try {
    const p = await ctx.newPage();
    await p.addInitScript(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (this === localStorage && k === window.failStudyKey) throw new DOMException("quota", "QuotaExceededError");
        return set.call(this, k, v);
      };
    });
    await p.goto(entry);
    await p.waitForFunction(() => !!navigator.serviceWorker.controller);
    await p.getByRole("radio", { name: "认词" }).tap();
    await p.getByRole("button", { name: /开始今日背词/ }).tap();
    const reveal = p.locator(".tap-reveal-btn");
    const pass = p.locator(".grade-btn.g-ok");
    const retry = p.getByRole("button", { name: "重试保存" });
    await reveal.tap();
    await p.evaluate(() => { window.failStudyKey = "srs"; });
    await pass.tap();
    await retry.waitFor();
    assert.deepEqual(await p.evaluate(() => [qi, todayNewCount(), document.getElementById("main").inert]), [0, 0, true]);
    await retry.tap();
    await p.evaluate(() => { window.failStudyKey = null; });
    await retry.tap();
    await retry.waitFor({ state: "hidden" });
    assert.deepEqual(await p.evaluate(() => [qi, todayNewCount(), S[Q[0].w].r]), [1, 1, 1]);

    await reveal.tap();
    const next = await p.evaluate(() => { window.failStudyKey = "cet6_sess"; return Q[2].w; });
    await pass.tap();
    await retry.waitFor();
    assert.equal(await p.evaluate(() => qi), 1);
    await p.reload();
    await p.getByRole("button", { name: /继续上次进度/ }).tap();
    assert.deepEqual(await p.evaluate(() => [
      Q[qi].w, qi, todayNewCount(), S[Q[1].w].r, localStorage.getItem("cet6_attempt"),
    ]), [next, 2, 2, 1, null]);
    console.log("PASS 评分中断锁定、原地重试、刷新后幂等恢复");
  } finally { await ctx.close(); }
}

async function localFiles() {
  const ctx = await isolated(360, 640, true);
  try {
    const p = await ctx.newPage();
    const requests = [];
    p.on("request", req => requests.push(req.url().split("/").pop()));
    await p.goto(new URL("../docs/index.html", import.meta.url).href);
    assert.deepEqual(requests, ["index.html", "data.js"]);
    assert.deepEqual(await p.evaluate(() => [WORD_LIST.length, !!document.querySelector("link[rel=manifest]"), webShell]),
      [6081, false, false]);
    const native = await ctx.newPage();
    await native.addInitScript(() => { window.AndroidAudio = {}; });
    await native.goto(entry);
    assert.deepEqual(await native.evaluate(async () => [
      WORD_LIST.length, webShell, (await navigator.serviceWorker.getRegistrations()).length,
    ]), [6081, false, 0]);
    console.log("PASS file 双文件加载及模拟原生桥不注册 SW");
  } finally { await ctx.close(); }
}

try {
  browser = await chromium.launch({ executablePath: chrome, headless: true, args: [
    "--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
  ] });
  console.log("Chrome", browser.version());
  for (const [width, height] of [[360, 640], [390, 844], [430, 932]]) await ui(width, height);
  await interruptedReview();
  await pwa();
  await localFiles();
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
