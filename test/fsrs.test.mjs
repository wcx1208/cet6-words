import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTML_PATH = process.env.CET6_HTML_PATH
  ? path.resolve(process.env.CET6_HTML_PATH)
  : path.resolve(__dirname, "../docs/index.html");
const DATA_PATH = process.env.CET6_DATA_PATH
  ? path.resolve(process.env.CET6_DATA_PATH)
  : (fs.existsSync(path.resolve(__dirname, "../docs/data.js"))
      ? path.resolve(__dirname, "../docs/data.js")
      : path.resolve(__dirname, "../../cet6-review/data.js"));

const htmlRaw = fs.readFileSync(HTML_PATH, "utf8");
const dataRaw = fs.existsSync(DATA_PATH) ? fs.readFileSync(DATA_PATH, "utf8") : "const WORDS=[];";

function extractMainScript(html) {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length > 0, "index.html must contain inline <script>");
  return scripts[scripts.length - 1][1];
}

function createFakeDom(initialStorage = {}, options = {}) {
  const store = new Map(Object.entries(initialStorage));
  let throwOnSetKeys = new Set(options.throwOnSetKeys || []);

  const localStorage = {
    get length() { return store.size; },
    key(i) { return [...store.keys()][i] ?? null; },
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) {
      if (throwOnSetKeys.has(k) || throwOnSetKeys.has("*")) {
        const err = new Error("QuotaExceededError");
        err.name = "QuotaExceededError";
        throw err;
      }
      store.set(String(k), String(v));
    },
    removeItem(k) { store.delete(k); },
    clear() { store.clear(); },
  };

  const sessionStore = new Map();
  const sessionStorage = {
    getItem(k) { return sessionStore.has(k) ? sessionStore.get(k) : null; },
    setItem(k, v) { sessionStore.set(String(k), String(v)); },
    removeItem(k) { sessionStore.delete(k); },
  };

  function makeClassList(el) {
    return {
      _set: new Set(),
      add(...cs) { cs.forEach((c) => this._set.add(c)); },
      remove(...cs) { cs.forEach((c) => this._set.delete(c)); },
      toggle(c, force) {
        if (force === undefined) {
          if (this._set.has(c)) { this._set.delete(c); return false; }
          this._set.add(c); return true;
        }
        if (force) this._set.add(c); else this._set.delete(c);
        return !!force;
      },
      contains(c) { return this._set.has(c); },
    };
  }

  function makeEl(id = "") {
    const styleProps = new Map();
    const attrs = new Map();
    const el = {
      id,
      innerHTML: "",
      textContent: "",
      value: "",
      scrollTop: 0,
      clientHeight: 600,
      firstChild: { textContent: "" },
      classList: makeClassList(),
      attrs,
      style: {
        display: "",
        width: "",
        strokeDashoffset: "",
        setProperty(k, v) { styleProps.set(k, String(v)); },
        removeProperty(k) { styleProps.delete(k); },
        getPropertyValue(k) { return styleProps.get(k) || ""; },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      querySelector() { return null; },
      focus() {},
      select() {},
      setSelectionRange() {},
      addEventListener() {},
      closest() { return null; },
    };
    return el;
  }

  const elements = new Map([
    ["main", makeEl("main")],
    ["nav", makeEl("nav")],
    ["modal-root", makeEl("modal-root")],
    ["toast-root", makeEl("toast-root")],
    ["save-fail-bar", makeEl("save-fail-bar")],
    ["top-plan-pill", makeEl("top-plan-pill")],
    ["theme-quick", makeEl("theme-quick")],
    ["imp", makeEl("imp")],
  ]);

  const docEl = makeEl("html");
  const bodyEl = makeEl("body");
  const listeners = new Map();
  const audioCreated = [];

  class FakeAudio {
    constructor(src) {
      this.src = src;
      audioCreated.push(src);
    }
    play() { return Promise.resolve(); }
    pause() {}
  }

  const document = {
    hidden: false,
    documentElement: docEl,
    body: bodyEl,
    activeElement: null,
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, makeEl(id));
      return elements.get(id);
    },
    querySelectorAll() { return []; },
    createElement(tag) { return makeEl(tag); },
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    dispatchEvent() {},
    execCommand() { return false; },
  };

  const sandbox = {
    console,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    JSON,
    RegExp,
    Error,
    Promise,
    encodeURIComponent,
    decodeURIComponent,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    localStorage,
    sessionStorage,
    document,
    Audio: FakeAudio,
    CustomEvent: class CustomEvent { constructor(t) { this.type = t; } },
    setTimeout: (fn) => { return 1; },
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: (fn) => { if (typeof fn === "function") fn(); return 1; },
    navigator: { clipboard: null },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener(ev, fn) {
      if (!listeners.has("win:" + ev)) listeners.set("win:" + ev, []);
      listeners.get("win:" + ev).push(fn);
    },
    removeEventListener() {},
    scrollTo: () => {},
    AndroidAudio: options.AndroidAudio || null,
  };
  sandbox.window = sandbox;

  const ctx = vm.createContext(sandbox);
  // Load minimal sample WORDS unless fullWords requested
  if (options.emptyWords) {
    vm.runInContext("const WORDS = [];", ctx);
  } else if (options.fullWords) {
    vm.runInContext(dataRaw, ctx);
  } else {
    vm.runInContext(`const WORDS = [
      { w: "abandon", i: "/əˈbændən/", m: "v. 放弃；抛弃；n. 放任", t: "C", c: "动词", imp: 3, en: "to leave completely", ex: "Never abandon hope.", exm: "永不放弃希望。", cf: [["abundant","形近"]] },
      { w: "ability", i: "/əˈbɪləti/", m: "n. 能力；才能", t: "C", c: "名词", imp: 3, en: "power or skill", ex: "She has the ability to succeed.", exm: "她有成功的能力。" },
      { w: "absent", i: "/ˈæbsənt/", m: "adj. 缺席的；v. 缺席", t: "B", c: "形容词", imp: 2, en: "not present", ex: "He was absent yesterday.", exm: "他昨天缺席了。" },
      { w: "absolute", i: "/ˈæbsəluːt/", m: "adj. 绝对的；完全的", t: "T", c: "形容词", imp: 2, en: "total and complete", ex: "Absolute silence filled the room.", exm: "房间里一片寂静。" },
      { w: "absorb", i: "/əbˈzɔːrb/", m: "v. 吸收；吸引", t: "J", c: "动词", imp: 3, en: "to take in", ex: "Plants absorb water.", exm: "植物吸收水分。" }
    ];`, ctx);
  }
  vm.runInContext(extractMainScript(htmlRaw), ctx);

  return {
    ctx,
    store,
    elements,
    docEl,
    bodyEl,
    audioCreated,
    dispatchDocument(event) { for (const fn of listeners.get(event) || []) fn(); },
    setThrowOnSetKeys(keys) { throwOnSetKeys = new Set(keys); },
  };
}

test("FSRS-6: 连续 Hard 曲线打破 iv===1 自锁并合理递增 (1->2->3->4->5...)", () => {
  const { ctx } = createFakeDom();
  let s = null;
  let now = 1_700_000_000_000;
  const ivs = [];
  for (let i = 0; i < 8; i++) {
    assert.equal(ctx.nextIntervalLabel(1, s), (() => {
      const s2 = ctx.next(s, 1);
      return s2.iv <= 1 ? "明天" : `${s2.iv}天后`;
    })());
    s = ctx.next(s, 1, now);
    ivs.push(s.iv);
    now += Math.max(1, s.iv) * 86_400_000;
  }
  assert.deepEqual(ivs.slice(0, 5), [1, 2, 3, 4, 5]);
  for (let i = 1; i < ivs.length; i++) {
    assert.ok(ivs[i] > ivs[i - 1], `Expected iv[${i}]=${ivs[i]} > iv[${i - 1}]=${ivs[i - 1]}`);
  }
});

test("FSRS-6: 连续 Again 保持 10 分钟重学与 wCnt 递增", () => {
  const { ctx } = createFakeDom();
  let s = null;
  let now = 1_700_000_000_000;
  for (let i = 1; i <= 5; i++) {
    assert.equal(ctx.nextIntervalLabel(0, s), "10分钟后");
    s = ctx.next(s, 0, now);
    assert.equal(s.iv, 0);
    assert.equal(s.g, 0);
    assert.equal(s.wCnt, i);
    assert.equal(s.due, now + 10 * 60_000);
    now += 10 * 60_000;
  }
});

test("FSRS-6: Good 与 Easy 曲线平稳增长且受软上限约束，并在 iv=180 处饱和", () => {
  const { ctx } = createFakeDom();

  // Good curve
  let sg = null;
  let now = 1_700_000_000_000;
  const goodIvs = [];
  for (let i = 0; i < 6; i++) {
    sg = ctx.next(sg, 2, now);
    goodIvs.push(sg.iv);
    now += Math.max(1, sg.iv) * 86_400_000;
  }
  assert.equal(goodIvs[0], 3);
  assert.ok(goodIvs[1] > goodIvs[0] && goodIvs[2] > goodIvs[1]);
  assert.equal(goodIvs[goodIvs.length - 1], 180);

  // Easy curve with soft cap (no 11x jump from 7 -> 78)
  let se = null;
  now = 1_700_000_000_000;
  const easyIvs = [];
  for (let i = 0; i < 6; i++) {
    const prevIv = se ? se.iv : 0;
    se = ctx.next(se, 3, now);
    easyIvs.push(se.iv);
    if (prevIv > 0) {
      assert.ok(se.iv <= Math.round(prevIv * 3.5) + 1, `Easy jump too large: ${prevIv} -> ${se.iv}`);
    }
    now += Math.max(1, se.iv) * 86_400_000;
  }
  assert.equal(easyIvs[0], 7);
  assert.ok(easyIvs[1] <= 26, `Second Easy should be capped smoothly, got ${easyIvs[1]}`);
  assert.equal(easyIvs[easyIvs.length - 1], 180);
  assert.ok(se.s <= 365);
  assert.ok(se.d >= 1 && se.d <= 10);
});

test("旧版 SRS/CFG 迁移兼容：缺少 s/d/lr 的旧记录与 cfg.wallImg 自动迁移", () => {
  const oldSrs = {
    abandon: { iv: 5, e: 2.3, ease: 2.3, due: Date.now() + 86_400_000, r: 3, wCnt: 0, star: false, g: 2 },
    ghost: { iv: 0, e: 2.5, due: 0, r: 0, wCnt: 0, star: false, g: 1 },
  };
  const oldCfg = { daily: 30, wall: "custom", wallImg: "data:image/jpeg;base64,OLDIMG" };
  const { ctx, store, docEl } = createFakeDom({
    srs: JSON.stringify(oldSrs),
    cfg: JSON.stringify(oldCfg),
  });

  // Empty ghost shell removed
  assert.equal(ctx.S.ghost, undefined);
  // Legacy card migrated cleanly on next()
  const updated = ctx.next(ctx.S.abandon, 2);
  assert.ok(Number.isFinite(updated.iv) && updated.iv >= 5);
  assert.ok(Number.isFinite(updated.s) && updated.s > 0);
  assert.ok(Number.isFinite(updated.d) && updated.d >= 1 && updated.d <= 10);

  // Legacy wallImg migrated to localStorage.wall_img and deleted from CFG
  assert.equal(store.get("wall_img"), "data:image/jpeg;base64,OLDIMG");
  assert.equal("wallImg" in ctx.CFG, false);
  assert.equal(docEl.classList.contains("wall-custom"), true);
});

test("P0-2 壁纸持久化：custom 壁纸基于 localStorage.wall_img 生效，失败分支不写回 CFG.wallImg", () => {
  const { ctx, docEl } = createFakeDom({
    cfg: JSON.stringify({ wall: "custom", wallA: 0.7, uiA: 0.75 }),
    wall_img: "data:image/jpeg;base64,TESTWALL",
  });
  assert.equal(docEl.classList.contains("wall-custom"), true);
  assert.equal(docEl.style.getPropertyValue("--wall-img"), 'url("data:image/jpeg;base64,TESTWALL")');
  assert.equal("wallImg" in ctx.CFG, false);

  // When wall_img missing, gracefully falls back without wall-custom
  const env2 = createFakeDom({
    cfg: JSON.stringify({ wall: "custom" }),
  });
  assert.equal(env2.docEl.classList.contains("wall-custom"), false);
  assert.equal(env2.docEl.style.getPropertyValue("--wall-img"), "");
});

test("P1-5 safeLoad 损坏缓存保留与设置页高亮导出按钮", () => {
  const corruptRaw = '{"abandon":{"iv":3';
  const { ctx, store, elements } = createFakeDom({ srs: corruptRaw });
  assert.equal(vm.runInContext("storageRecovered", ctx), true);
  assert.equal(store.has("srs"), false);

  const corruptKeys = [...store.keys()].filter((k) => k.startsWith("srs_corrupt_"));
  assert.equal(corruptKeys.length, 1);
  assert.equal(store.get(corruptKeys[0]), corruptRaw);

  ctx.go("set");
  const mainHtml = elements.get("main").innerHTML;
  assert.match(mainHtml, /btn-export-corrupt/);
  assert.match(mainHtml, /导出损坏缓存副本/);

  ctx.exportCorruptBackup();
  const impVal = elements.get("imp").value;
  assert.equal(JSON.parse(impVal)[corruptKeys[0]], corruptRaw);
});

test("P1-5 saveFailed 常驻红色告警条：写入失败挂起，仅在对应写入恢复成功后自动清除", () => {
  const env = createFakeDom();
  const { ctx, elements, setThrowOnSetKeys } = env;

  setThrowOnSetKeys(["srs"]);
  assert.equal(ctx.saveSrsOnly(), false);
  assert.equal(ctx.saveFailed, true);
  const bar = elements.get("save-fail-bar");
  assert.equal(bar.style.display, "");
  assert.match(bar.innerHTML, /save-fail-bar/);
  assert.match(bar.innerHTML, /立即导出备份/);

  // Saving hist must NOT clear saveFailed while srs is still failed
  assert.equal(ctx.saveHistOnly(), true);
  assert.equal(ctx.saveFailed, true);
  assert.notEqual(bar.innerHTML, "");

  // Restoring storage and saving srs clears saveFailed and banner
  setThrowOnSetKeys([]);
  assert.equal(ctx.saveSrsOnly(), true);
  assert.equal(ctx.saveFailed, false);
  assert.equal(bar.style.display, "none");
  assert.equal(bar.innerHTML, "");
});

test("P1-6 安全原子导入 importP()：拦截畸形/越界/原型污染数据，二次确认后自动备份再覆盖", () => {
  const initialSrs = { abandon: { iv: 4, e: 2.5, ease: 2.5, due: 1700000000000, r: 2, wCnt: 0, star: false, g: 2 } };
  const env = createFakeDom({
    srs: JSON.stringify(initialSrs),
    hist: JSON.stringify({ "Mon Nov 10 2026": 12 }),
  });
  const { ctx, store, elements } = env;

  // Reject malformed / malicious payloads without mutating S/H/CFG
  const badPayloads = [
    "",
    "{bad json",
    "[]",
    JSON.stringify({ srs: null }),
    JSON.stringify({ srs: { foo: { iv: "abc" } } }),
    JSON.stringify({ srs: { foo: { iv: 3, d: 99 } } }),
    JSON.stringify({ srs: { foo: { iv: -5 } } }),
    JSON.stringify({ srs: { foo: { iv: 3 } }, hist: { today: "oops" } }),
    '{"srs":{"__proto__":{"iv":3}}}',
  ];
  for (const p of badPayloads) {
    assert.equal(ctx.importP(p), false, `Should reject payload: ${p}`);
    assert.equal(ctx.S.abandon.iv, 4);
    assert.equal(ctx.S.foo, undefined);
    assert.equal(elements.get("modal-root").innerHTML, "");
  }

  // Valid payload (with raw literal __proto__) opens confirmation modal and does NOT mutate S yet
  const validBackup = '{"srs":{"ability":{"iv":10,"s":10,"d":4.5,"due":1700500000000,"r":4,"wCnt":0,"star":true,"g":2}},"hist":{"Tue Nov 11 2026":25},"cfg":{"daily":45,"evilKey":"XSS","__proto__":{"polluted":true}},"tier":"B","mode":"quiz","dstat":{"ok":5,"fuzzy":2,"bad":1}}';
  assert.equal(ctx.importP(validBackup), true);
  assert.match(elements.get("modal-root").innerHTML, /btn-confirm-import/);
  assert.match(elements.get("modal-root").innerHTML, /backup_pre_import/);
  // Before confirmation, S is still untouched
  assert.equal(ctx.S.abandon.iv, 4);
  assert.equal(ctx.S.ability, undefined);

  // Cancel preserves S
  ctx.cancelImportP();
  assert.equal(ctx.S.abandon.iv, 4);

  // Confirm backs up current progress and atomically replaces S/H/CFG/dstat (whitelist only)
  assert.equal(ctx.importP(validBackup), true);
  assert.equal(ctx.confirmImportP(), true);
  assert.equal(ctx.S.abandon, undefined);
  assert.equal(ctx.S.ability.iv, 10);
  assert.equal(ctx.H["Tue Nov 11 2026"], 25);
  assert.equal(ctx.CFG.daily, 45);
  assert.equal("evilKey" in ctx.CFG, false);
  assert.equal(({}).polluted, undefined);
  assert.deepEqual(JSON.parse(store.get("dstat")), { ok: 5, fuzzy: 2, bad: 1 });

  const preBackup = JSON.parse(store.get("backup_pre_import"));
  assert.equal(preBackup.srs.abandon.iv, 4);
});

test("P0 原子导入失败回滚：backup_pre_import / srs / hist / tier 任一写失败均保持原内存与磁盘（含 wall_img）一致", () => {
  const validBackup = JSON.stringify({
    srs: { ability: { iv: 10, s: 10, d: 4.5, due: 1700500000000, r: 4, wCnt: 0, star: true, g: 2 } },
    hist: { "Tue Nov 11 2026": 25 },
    cfg: { daily: 45, wall: "custom", wallImg: "data:image/jpeg;base64,NEWWALL" },
    tier: "B",
    mode: "quiz",
  });
  for (const failKey of ["backup_pre_import", "srs", "hist", "tier"]) {
    const env = createFakeDom({
      srs: JSON.stringify({ abandon: { iv: 4, e: 2.5, ease: 2.5, due: 1700000000000, r: 2, wCnt: 0, star: false, g: 2 } }),
      hist: JSON.stringify({ "Mon Nov 10 2026": 12 }),
      cfg: JSON.stringify({ daily: 20, wall: "custom" }),
      wall_img: "data:image/jpeg;base64,OLDWALL",
      tier: "C",
    });
    const { ctx, store, setThrowOnSetKeys } = env;
    setThrowOnSetKeys([failKey]);
    assert.equal(ctx.importP(validBackup), true);
    assert.equal(ctx.confirmImportP(), false, `Should abort when ${failKey} fails`);
    // Memory untouched
    assert.equal(ctx.S.abandon.iv, 4);
    assert.equal(ctx.S.ability, undefined);
    assert.equal(ctx.H["Mon Nov 10 2026"], 12);
    assert.equal(ctx.H["Tue Nov 11 2026"], undefined);
    assert.equal(vm.runInContext("tier", ctx), "C");
    // Disk rolled back cleanly (including wall_img untouched)
    assert.equal(JSON.parse(store.get("srs")).abandon.iv, 4);
    assert.equal(JSON.parse(store.get("hist"))["Mon Nov 10 2026"], 12);
    assert.equal(store.get("tier"), "C");
    assert.equal(store.get("wall_img"), "data:image/jpeg;base64,OLDWALL");
  }
});

test("P0 safeLoad 写满保护源键不删旧副本 + 坏数值字符串不崩溃 + applyTheme 容错", () => {
  const env = createFakeDom({
    hist: "{corrupt-hist",
    hist_corrupt_111: "{older-backup",
    srs: JSON.stringify({ abandon: { iv: 30, s: "30", d: "3.5", r: 3, wCnt: 0, star: false, g: 2, due: 0 } }),
  }, { throwOnSetKeys: ["hist_corrupt", "theme", "*"] });
  const { ctx, store, elements } = env;
  // Original corrupt source key and older backup MUST survive when storage is read-only/full
  assert.equal(store.get("hist"), "{corrupt-hist");
  assert.equal(store.get("hist_corrupt_111"), "{older-backup");
  // saveHistOnly refuses to overwrite protected corrupt hist key
  assert.equal(ctx.saveHistOnly(), false);
  assert.equal(store.get("hist"), "{corrupt-hist");
  // String s:"30" safely sanitized so study page does not throw toFixed is not a function
  assert.equal(typeof ctx.S.abandon.s, "number");
  assert.doesNotThrow(() => {
    ctx.start(true);
    elements.get("main").innerHTML;
  });
  // applyTheme safe when localStorage throws
  assert.doesNotThrow(() => ctx.applyTheme("dark"));
});

test("P1 队列、跨模式撤销、mastered、Easy>Good、escH 双引号转义与 dstat 重置", () => {
  const { ctx, elements, store } = createFakeDom({
    srs: JSON.stringify({
      abandon: { iv: 30, s: 30, d: 3, r: 3, wCnt: 0, star: true, g: 2, due: Date.now() + 30 * 86400000 },
    }),
    dstat: JSON.stringify({ ok: 4, fuzzy: 1, bad: 2 }),
  });

  // 1) Easy >= Good + 1 on learned card (Good->Good=15 vs Good->Easy must be >=16)
  let sNew = ctx.next(null, 2, 1_700_000_000_000);
  const t2 = 1_700_000_000_000 + sNew.iv * 86_400_000;
  const g2 = ctx.next(sNew, 2, t2);
  const e2 = ctx.next(sNew, 3, t2);
  assert.ok(e2.iv > g2.iv, `Expected Easy (${e2.iv}) > Good (${g2.iv})`);

  // 2) mastered() excludes card right after Again even if s >= 8
  const afterAgain = ctx.next(ctx.S.abandon, 0, Date.now() + 3600_000);
  assert.ok(afterAgain.s >= 8, "high stability stays >=8 after immediate lapse");
  ctx.S.abandon = afterAgain;
  assert.equal(vm.runInContext('mastered("abandon")', ctx), false);

  // 3) session("review") must NOT pull killed 30-day starred word when dueN === 0
  ctx.S.abandon = { iv: 30, s: 30, d: 3, r: 3, wCnt: 0, star: true, g: 2, due: Date.now() + 30 * 86400000 };
  assert.equal(ctx.session("C", "review").length, 0);

  // 4) Daily quota counts first-time learned words via H[today+"_new_"+tier]
  ctx.CFG.daily = 1;
  assert.equal(ctx.session("C", "learn").length, 1);
  ctx.setMode("card");
  ctx.startLearnOnly();
  ctx.reveal();
  ctx.grade(2);
  assert.equal(ctx.session("C", "learn").length, 0);

  // 5) Cross-mode undo resets cleanly instead of leaving revealed=true & quizPick=-1
  ctx.prevWord();
  ctx.switchStudyMode("quiz");
  ctx.prevWord();
  assert.equal(vm.runInContext("revealed", ctx), false);
  assert.equal(vm.runInContext("quizPick", ctx), -1);

  // 6) escH escapes double/single quotes for attribute safety
  assert.equal(vm.runInContext(`escH('a"b\\'c')`, ctx), "a&quot;b&#39;c");

  // 7) confirmReset clears dstat as well
  ctx.confirmReset();
  assert.equal(store.get("dstat"), undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext("drillStats", ctx))), { ok: 0, fuzzy: 0, bad: 0 });

  // 8) Check dstat included in exportP()
  ctx.exportP();
  assert.ok("dstat" in JSON.parse(elements.get("imp").value));

  // 9) relearnSet persisted in sessionStorage across resumeSession()
  ctx.setMode("card");
  ctx.start(true);
  ctx.reveal();
  ctx.grade(0);
  assert.equal(vm.runInContext("relearnSet.size", ctx), 1);
  ctx.resumeSession();
  assert.equal(vm.runInContext("relearnSet.size", ctx), 1);
});

test("P2-7 联网兜底发音开关与 Android #pack-bar 校验状态", () => {
  let nativePackCnt = 5;
  let nativePackReady = false;
  let nativePackState = "idle";
  let nativeOnlineSync = null;
  const mockAndroid = {
    play: () => false,
    stop: () => {},
    setDark: () => {},
    setOnlineAudio: (v) => { nativeOnlineSync = v; },
    sentencePlay: () => false,
    cacheSentence: () => {},
    packCount: () => nativePackCnt,
    packReady: () => nativePackReady,
    downloadPack: () => {},
    downloadPackWithCount: () => {},
    packStatus: () => JSON.stringify({ state: nativePackState, percent: nativePackState === "error" ? 0 : -1, unzip: 0, count: nativePackCnt, ready: nativePackReady, error: nativePackState === "error" ? "<img src=x>" : "" }),
  };

  const { ctx, elements, audioCreated } = createFakeDom({}, { AndroidAudio: mockAndroid });
  // Default onlineAudio is true and synced to native
  assert.equal(ctx.CFG.onlineAudio, true);
  assert.equal(nativeOnlineSync, true);
  ctx.play("abandon");
  assert.equal(audioCreated.length, 1);

  // Turn off onlineAudio -> strictly offline, no Audio() network request
  ctx.CFG.onlineAudio = false;
  ctx.play("ability");
  ctx.playLongSentence("This is a long test sentence that is not cached locally.");
  ctx.playTts("absent");
  assert.equal(audioCreated.length, 1);

  // Fake count >= SENT_TOTAL WITHOUT ready:true MUST NOT report 100% / all offline
  nativePackCnt = 5;
  nativePackReady = false;
  ctx.go("set");
  let setHtml = elements.get("main").innerHTML;
  assert.doesNotMatch(setHtml, /全部例句已离线/);
  assert.match(setHtml, /id="pack-bar"[^>]*width:0%/);

  // Error state MUST keep bar at 0% and escape HTML in error text
  nativePackState = "error";
  ctx.go("set");
  setHtml = elements.get("main").innerHTML;
  assert.match(setHtml, /id="pack-bar"[^>]*width:0%/);
  assert.match(setHtml, /&lt;img src=x&gt;/);

  // Verified ready:true shows 100% and complete label
  nativePackState = "idle";
  nativePackReady = true;
  ctx.go("set");
  setHtml = elements.get("main").innerHTML;
  assert.match(setHtml, /id="pack-bar"[^>]*width:100%/);
  assert.match(setHtml, /全部例句已离线/);
  assert.match(setHtml, /allowBackup/);
});

test("v3.8 静态卫生检查：零特殊 Unicode 空格、零外部 CDN/字体依赖、关键 SVG/胶囊修复生效", () => {
  assert.equal([...htmlRaw.matchAll(/[\u3000\u00a0\u2000-\u200f\u202f\u205f\ufeff]/g)].length, 0, "index.html must contain zero special unicode spaces");
  const urls = [...new Set([...htmlRaw.matchAll(/https?:\/\/[^\s"'`<>)]+/g)].map((m) => m[0]))];
  for (const u of urls) {
    assert.ok(
      u.startsWith("https://fanyi.baidu.com/") ||
      u.startsWith("https://dict.youdao.com/") ||
      u.startsWith("https://github.com/wcx1208/cet6-words/"),
      `Unexpected external URL: ${u}`
    );
  }
  assert.equal(htmlRaw.includes('fill="var(--surf-rgb)"'), false, "Milestone SVG must not use bare rgb triplet in fill");

  const { ctx, elements } = createFakeDom();
  const meaningHtml = ctx.renderMeaning("v. 放弃；n. 放任");
  assert.ok(meaningHtml.includes("pos-v") && meaningHtml.includes("pos-n"));
  assert.equal(meaningHtml.includes("white-space:nowrap"), false);

  // Single-POS and rare POS tags also render .pos-tag capsules
  const singleMeaning = ctx.renderMeaning("n. 能力；才能");
  assert.ok(singleMeaning.includes("pos-n") && singleMeaning.includes("pos-tag"));
  assert.ok(ctx.renderMeaning("pron. 他们；pl. 复数").includes("pos-tag"));

  // Web mode hides empty #pack-bar progress track
  ctx.go("set");
  assert.equal(elements.get("main").innerHTML.includes('id="pack-bar"'), false);

  ctx.go("stat");
  const statHtml = elements.get("main").innerHTML;
  const hmPart = statHtml.match(/class="heatmap-grid"[\s\S]*?<\/div><\/div>/);
  assert.ok(hmPart, "heatmap-grid must render");
  assert.match(statHtml, /class="hm-cell" data-lv="0"/);
  assert.match(statHtml, /class="hm-cell" data-lv="1"/);
  assert.match(statHtml, /class="hm-cell" data-lv="4"/);

  // drillGrade multi-round completion check
  ctx.go("trans");
  ctx.drillSetTag("中国文化");
  const len = ctx.eval ? 0 : vm.runInContext("drillOrder.length", ctx);
  assert.ok(len > 1);
  for (let i = 0; i < len - 1; i++) {
    ctx.drillGrade(2);
    assert.equal(vm.runInContext("drillRound.ok", ctx), i + 1);
  }
  ctx.drillGrade(2);
  assert.equal(vm.runInContext("drillRound.ok", ctx), 0, "drillRound should reset after completing full round");
});

test("v3.8.4 应用及 v3.8.2 语音包版本一致性、首项异常快照保留与无遮挡样式检查", () => {
  const ktPath = path.resolve(__dirname, "../app/src/main/java/com/wcx/mywords/MainActivity.kt");
  const gradlePath = path.resolve(__dirname, "../app/build.gradle.kts");

  assert.match(htmlRaw, /releases\/download\/v3\.8\.2\/sentence-voice-pack\.zip/);
  assert.match(htmlRaw, /body\.has-save-fail header\.topbar/);
  assert.match(htmlRaw, /html\.dark \.pos-n \.pos-tag/);
  assert.match(htmlRaw, /html\.dark \.pos-adj \.pos-tag/);
  assert.match(htmlRaw, /html\.dark \.pos-adv \.pos-tag/);
  assert.equal(htmlRaw.includes("1~500"), false);

  if (fs.existsSync(ktPath)) {
    const ktRaw = fs.readFileSync(ktPath, "utf8");
    assert.match(ktRaw, /const val PACK_VERSION = "v3\.8\.2"/);
    assert.match(ktRaw, /const val PACK_HASH = "5cf24ea656c78034aefe3936a5ba2415bef7e97fb6c9196bd88792cc8d07aad8"/);
    assert.match(ktRaw, /AUDIOFOCUS_LOSS_TRANSIENT/);
    assert.match(ktRaw, /seenEntries\.add\(safeName\)/);
    assert.equal([...ktRaw.matchAll(/[\u3000\u00a0\u2000-\u200f\u202f\u205f\ufeff]/g)].length, 0);
  }
  if (fs.existsSync(gradlePath)) {
    const gRaw = fs.readFileSync(gradlePath, "utf8");
    assert.match(gRaw, /versionCode\s*=\s*33/);
    assert.match(gRaw, /versionName\s*=\s*"3\.8\.4"/);
    assert.match(gRaw, /destinationDir\.mkdirs\(\)/);
    assert.match(gRaw, /dependsOn\(syncWebDocs\)/);
    assert.match(gRaw, /dependsOn\("verifyWebDocs"\)/);
    assert.equal([...gRaw.matchAll(/[\u3000\u00a0\u2000-\u200f\u202f\u205f\ufeff]/g)].length, 0);
  }

  // First SRS entry being non-object must still snapshot raw SRS before deleting
  const rawBadFirst = JSON.stringify({
    ghostBad: null,
    abandon: { iv: 3, s: 3, d: 4, r: 2, wCnt: 0, star: false, g: 2, due: 0 },
  });
  const env = createFakeDom({ srs: rawBadFirst });
  assert.equal(env.ctx.S.ghostBad, undefined);
  assert.equal(env.ctx.S.abandon.iv, 3);
  const snapKeys = [...env.store.keys()].filter((k) => k.startsWith("srs_types_corrupt_"));
  assert.equal(snapKeys.length, 1);
  assert.equal(env.store.get(snapKeys[0]), rawBadFirst);

  // save-fail-bar on set page with native bridge done+ready:false refreshes cleanly
  const mockAndroid = {
    play: () => false,
    stop: () => {},
    setDark: () => {},
    setOnlineAudio: () => {},
    sentencePlay: () => false,
    cacheSentence: () => {},
    packCount: () => 10,
    packReady: () => false,
    downloadPack: () => {},
    downloadPackWithCount: () => {},
    packStatus: () => JSON.stringify({ state: "done", percent: 100, unzip: 10, count: 10, ready: false, version: "v3.8.2", error: "" }),
  };
  const env2 = createFakeDom({}, { AndroidAudio: mockAndroid });
  env2.ctx.go("set");
  assert.doesNotMatch(env2.elements.get("main").innerHTML, /全部例句已离线/);
  assert.match(env2.elements.get("main").innerHTML, /id="pack-bar"[^>]*width:0%/);
  mockAndroid.packStatus = () => JSON.stringify({ state: "done", percent: 100 });
  env2.dispatchDocument("packstate");
  assert.notEqual(env2.elements.get("pack-bar").style.width, "100%");
  mockAndroid.packStatus = () => JSON.stringify({ state: "done", ready: true });
  env2.dispatchDocument("packstate");
  assert.equal(env2.elements.get("pack-bar").style.width, "100%");
});

test("P0 #1 启动容错：缺少 data.js 或 storage 异常时不崩溃且展示重试界面", () => {
  const throwingStorage = {
    get length() { throw new Error("SecurityError"); },
    key() { throw new Error("SecurityError"); },
    getItem() { throw new Error("SecurityError"); },
    setItem() { throw new Error("SecurityError"); },
    removeItem() { throw new Error("SecurityError"); },
  };
  const elements = new Map();
  const makeEl = (id = "") => ({
    id, innerHTML: "", textContent: "", value: "", scrollTop: 0, clientHeight: 600,
    firstChild: { textContent: "" },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ""; } },
    setAttribute() {}, getAttribute() { return null; }, querySelector() { return null; },
    addEventListener() {}, focus() {}, select() {}, setSelectionRange() {}, closest() { return null; },
  });
  const sandbox = {
    console, Math, Date, Number, String, Boolean, Array, Object, Map, Set, JSON, RegExp, Error, Promise,
    encodeURIComponent, decodeURIComponent, parseInt, parseFloat, isNaN, isFinite,
    localStorage: throwingStorage, sessionStorage: throwingStorage,
    document: {
      hidden: false, documentElement: makeEl("html"), body: makeEl("body"), activeElement: null,
      getElementById(id) { if (!elements.has(id)) elements.set(id, makeEl(id)); return elements.get(id); },
      querySelectorAll() { return []; }, createElement: makeEl, addEventListener() {}, dispatchEvent() {},
    },
    Audio: class { play() { return Promise.resolve(); } pause() {} },
    CustomEvent: class {},
    setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {},
    requestAnimationFrame: (fn) => { if (typeof fn === "function") fn(); return 1; },
    navigator: {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {}, removeEventListener() {}, scrollTo() {},
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  assert.doesNotThrow(() => vm.runInContext(extractMainScript(htmlRaw), ctx));
  assert.match(elements.get("main").innerHTML, /词库文件未能加载/);
  assert.match(elements.get("main").innerHTML, /重新加载/);
  const empty = createFakeDom({}, { emptyWords: true });
  assert.match(empty.elements.get("main").innerHTML, /重新加载词库/);
});

test("P1 #2 parseNote() 全量 6,081 词四分类精准解析（搭配/近义/短语/词根）", () => {
  const { ctx } = createFakeDom({}, { fullWords: true });
  const wordList = vm.runInContext("WORD_LIST", ctx);
  const wordMap = vm.runInContext("WORD_MAP", ctx);
  assert.equal(wordList.length, 6081);

  const pAband = ctx.parseNote(wordMap.get("abandonment"));
  assert.deepEqual([...pAband.syns], ["rejection", "loose"]);
  assert.equal(pAband.root, "");
  assert.equal(pAband.cols.length, 0);

  const pAcct = ctx.parseNote(wordMap.get("accountant"));
  assert.deepEqual([...pAcct.phrases], ["certified public accountant"]);
  assert.equal(pAcct.root, "");

  const pAbs = ctx.parseNote(wordMap.get("abstract"));
  assert.ok(pAbs.syns.includes("brief") && pAbs.syns.includes("summary"));
  assert.ok(pAbs.phrases.includes("in the abstract"));
  assert.ok(pAbs.root.includes("abs(离去)"));
  assert.equal(pAbs.cols.length, 0);

  const pGaze = ctx.parseNote(wordMap.get("gaze"));
  assert.ok(pGaze.root.includes("比尔·盖茨"), "internal middot in 比尔·盖茨 must be preserved");

  for (const w of wordList) {
    const pn = ctx.parseNote(w);
    assert.equal(/^近[:：]|^短语[:：]/.test(pn.root), false, `Misclassified root on ${w.w}: ${pn.root}`);
    assert.equal(pn.cols.some((c) => /^近[:：]|^短语[:：]/.test(c)), false, `Misclassified col on ${w.w}`);
  }
});

test("P1 #3 学习暂停与续学：localStorage 持久化、0进度清理、Back/Esc 不清空队列", () => {
  const { ctx, store, elements } = createFakeDom();
  ctx.setMode("card");
  ctx.start(true);
  // Exit with 0 progress must clear cet6_sess so Home does not show phantom Resume
  ctx.finishOrExitStudy();
  assert.equal(store.get("cet6_sess"), undefined);
  assert.doesNotMatch(elements.get("main").innerHTML, /继续上次进度/);

  // Complete 1 card, then press Android Back -> pauses cleanly and preserves queue in localStorage
  ctx.start(true);
  ctx.reveal();
  ctx.grade(2);
  assert.equal(ctx.handleAndroidBack(), "nav");
  assert.ok(store.get("cet6_sess"), "cet6_sess should persist in localStorage");
  assert.match(elements.get("main").innerHTML, /继续上次进度/);

  // Resume restores progress, then HUD button offers Pause vs Summary modal
  ctx.resumeSession();
  assert.equal(vm.runInContext("doneCnt", ctx), 1);
  ctx.finishOrExitStudy();
  assert.match(elements.get("modal-root").innerHTML, /暂停，稍后继续/);
  assert.match(elements.get("modal-root").innerHTML, /结束本轮并小结/);
  ctx.endStudyWithSummary();
  assert.equal(store.get("cet6_sess"), undefined);
});

test("P1 #4 FSRS-6 遗忘后 Hard<Good<Easy、跟练卡准确标签、Hard-only 不误标记牢与考前间隔压缩", () => {
  const { ctx } = createFakeDom();
  const DAY = 86_400_000, MIN = 60_000;
  // 4a: Post-lapse cards must strictly satisfy Hard(1d) < Good(>=2d) < Easy(>=4d)
  for (const seq of [[0], [2, 0], [2, 2, 0], [1, 0], [3, 0]]) {
    let st = null, t = 1_700_000_000_000;
    for (const g of seq) {
      st = ctx.next(st, g, t);
      t += g === 0 ? 10 * MIN : st.iv * DAY;
    }
    const h = ctx.next(st, 1, t);
    const gd = ctx.next(st, 2, t);
    const ez = ctx.next(st, 3, t);
    assert.equal(h.iv, 1, `Post-lapse Hard should be 1d after ${JSON.stringify(seq)}`);
    assert.ok(gd.iv > h.iv && ez.iv > gd.iv, `Expected Hard(${h.iv}) < Good(${gd.iv}) < Easy(${ez.iv})`);
  }

  // 4b: Relearn card labels accurately say relearn instead of "2天后"
  assert.match(ctx.nextIntervalLabel(2, null, true), /复测/);
  assert.doesNotMatch(ctx.nextIntervalLabel(2, null, true), /天后/);

  // 4c: Repeated Hard-only card MUST NOT be falsely marked mastered()
  let sh = null, now = 1_700_000_000_000;
  for (let i = 0; i < 6; i++) {
    sh = ctx.next(sh, 1, now);
    now += Math.max(1, sh.iv) * DAY;
  }
  ctx.S.abandon = sh;
  assert.equal(ctx.mastered("abandon"), false, "Hard-only card (g===1) must never be mastered");

  // Exam-deadline clamping compresses intervals when enabled
  const soon = new Date(Date.now() + 10 * DAY);
  ctx.CFG.examDate = `${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, "0")}-${String(soon.getDate()).padStart(2, "0")}`;
  ctx.CFG.examClamp = true;
  const clamped = ctx.next({ iv: 15, s: 15, d: 3.5, r: 4, wCnt: 0, g: 2, due: Date.now(), lr: Date.now() - 15 * DAY }, 2);
  assert.ok(clamped.iv <= 9, `Expected examClamp interval <= 9, got ${clamped.iv}`);
});

test("P1 #6 & #7 稳定每日目标环、翻译不污染词汇计数、markWordDue 不损坏历史与 giveHint 保留前缀", () => {
  const now = Date.now(), DAY = 86_400_000;
  const { ctx, elements } = createFakeDom({
    srs: JSON.stringify({
      abandon: { iv: 10, s: 10, d: 4.0, r: 3, wCnt: 0, star: false, g: 2, due: now - 1000, lr: now - 10 * DAY },
    }),
  });

  // Daily goal stays stable before & after completing a due review
  const goalBefore = ctx.dailyGoalTarget("C");
  ctx.setMode("card");
  ctx.startReviewOnly();
  ctx.reveal();
  ctx.grade(2);
  const goalAfter = ctx.dailyGoalTarget("C");
  assert.equal(goalAfter, goalBefore, "Completing due review must not shrink dailyGoalTarget");

  // drillGrade must NOT inflate H[today()]
  const todayKey = new Date().toDateString();
  const countBefore = ctx.H[todayKey] || 0;
  ctx.go("trans");
  ctx.drillSetTag("中国文化");
  ctx.drillGrade(2);
  assert.equal(ctx.H[todayKey] || 0, countBefore, "Translation drill must not pollute vocabulary count");

  // markWordDue preserves wCnt & stability on learned card
  ctx.S.abandon = { iv: 12, s: 12.5, d: 3.8, r: 4, wCnt: 0, star: false, g: 2, due: now + 12 * DAY, lr: now };
  ctx.markWordDue("abandon");
  assert.equal(ctx.S.abandon.wCnt, 0);
  assert.equal(ctx.S.abandon.r, 4);
  assert.equal(ctx.S.abandon.s, 12.5);
  assert.ok(ctx.S.abandon.due <= Date.now());

  // giveHint preserves user's already-correct typed prefix
  ctx.setMode("type");
  ctx.start(true);
  const curW = vm.runInContext("Q[qi].w", ctx);
  const pref = curW.slice(0, Math.min(4, curW.length - 2));
  vm.runInContext(`typed = ${JSON.stringify(pref)};`, ctx);
  ctx.giveHint();
  const afterHint = vm.runInContext("typed", ctx);
  assert.ok(afterHint.startsWith(pref) && afterHint.length === pref.length + 1, `Expected prefix "${pref}" extended by 1, got "${afterHint}"`);

  // Wrong answer in Quiz does not render a green .g-ok button
  ctx.switchStudyMode("quiz");
  const wrongIdx = (vm.runInContext("Q[qi]._ans", ctx) + 1) % 4;
  ctx.pick(wrongIdx);
  assert.doesNotMatch(elements.get("main").innerHTML, /grade-btn g-ok/);
});

test("P1/P2 导入导出安全、CSS URL 注入防护、样式与 Android 原生修复检查", () => {
  // Export clears wall:"custom"; import rejects SVG data URL & clears stale dstat when omitted
  const { ctx, store, elements } = createFakeDom({
    cfg: JSON.stringify({ wall: "custom", daily: 25 }),
    wall_img: "data:image/jpeg;base64,SAFEIMG",
    dstat: JSON.stringify({ ok: 9, fuzzy: 2, bad: 1 }),
  });
  ctx.exportP();
  const exported = JSON.parse(elements.get("imp").value);
  assert.equal(exported.cfg.wall, "none");

  const svgAttack = JSON.stringify({
    srs: { abandon: { iv: 3, s: 3, d: 4, r: 1, wCnt: 0, star: false, g: 2, due: 0 } },
    cfg: { wall: "custom", wallImg: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' },
  });
  assert.equal(ctx.importP(svgAttack), true);
  assert.equal(ctx.confirmImportP(), true);
  assert.notEqual(store.get("wall_img"), 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=');
  assert.equal(store.get("dstat"), undefined, "Importing backup without dstat should reset stale dstat");
  assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext("drillStats", ctx))), { ok: 0, fuzzy: 0, bad: 0 });

  // Static CSS / HTML / Kotlin / Manifest checks
  assert.match(htmlRaw, /overflow-x:clip/);
  assert.doesNotMatch(htmlRaw, /html\{[^}]*overflow-x:hidden/);
  assert.match(htmlRaw, /html\.dark\{[^}]*color-scheme:dark/);
  assert.equal(htmlRaw.includes("ambientDrift"), false, "GPU-draining ambientDrift animation should be removed");
  assert.match(htmlRaw, /内置 7 套/);
  assert.match(htmlRaw, /e\.ctrlKey\|\|e\.metaKey\|\|e\.altKey/);

  const ktPath = path.resolve(__dirname, "../app/src/main/java/com/wcx/mywords/MainActivity.kt");
  const ktRaw = fs.readFileSync(ktPath, "utf8");
  assert.match(ktRaw, /AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK/);
  assert.match(ktRaw, /AudioAttributes/);
  assert.match(ktRaw, /packExecutor/);
  assert.match(ktRaw, /audioIndexLatch/);
  assert.match(ktRaw, /atomicReplace/);
  assert.match(ktRaw, /resolveInitialDark/);

  const manifestPath = path.resolve(__dirname, "../app/src/main/AndroidManifest.xml");
  const manifestRaw = fs.readFileSync(manifestPath, "utf8");
  assert.equal(manifestRaw.includes('screenOrientation="portrait"'), false);
});

test("Verifier 回归：CFG.sfx 开关可正常关/开、生词本取消收藏实时同步计数与空态、col 搜索与深色主按钮高对比度", () => {
  // 1) CFG.sfx toggle handler must actually flip true -> false -> true
  assert.match(htmlRaw, /CFG\.sfx=!\(CFG\.sfx!==false\)/);
  assert.equal(htmlRaw.includes("CFG.sfx=!(CFG.sfx===false)"), false);
  const { ctx, elements } = createFakeDom({
    srs: JSON.stringify({
      abandon: { iv: 0, e: 2.5, ease: 2.5, due: 0, r: 0, wCnt: 0, star: true, g: 1 },
      ability: { iv: 0, e: 2.5, ease: 2.5, due: 0, r: 0, wCnt: 0, star: true, g: 1 },
    }),
  });
  ctx.go("set");
  const setHtml1 = elements.get("main").innerHTML;
  assert.match(setHtml1, /aria-checked="true"[^>]*aria-label="轻快音效开关"/);
  const sfxHandler = setHtml1.match(/onclick="(CFG\.sfx=[^"]+)"[^>]*aria-label="轻快音效开关"/);
  assert.ok(sfxHandler, "sfx toggle onclick handler should exist");
  vm.runInContext(sfxHandler[1], ctx);
  assert.equal(ctx.CFG.sfx, false, "First click on sfx switch must disable SFX");
  assert.match(elements.get("main").innerHTML, /aria-checked="false"[^>]*aria-label="轻快音效开关"/);
  vm.runInContext(sfxHandler[1], ctx);
  assert.equal(ctx.CFG.sfx, true, "Second click on sfx switch must re-enable SFX");

  // 2) Mistake Book unstar updates title/CTA/tab counts in place, and renders empty state on last unstar
  ctx.go("wrong");
  assert.match(elements.get("main").innerHTML, /生词与错词本（2）/);
  ctx.toggleStar("abandon");
  assert.equal(elements.get("wrong-title").textContent, "生词与错词本（1）");
  assert.equal(elements.get("wrong-tab-all").textContent, "全部 (1)");
  assert.equal(elements.get("wrong-tab-star").textContent, "仅星标 (1)");
  assert.match(elements.get("wrong-drill-btn").innerHTML, /专项特训 \(1\)/);
  ctx.toggleStar("ability");
  assert.match(elements.get("main").innerHTML, /当前生词与错词本为空/);

  // 3) Mistake Book search includes x.col
  const envFull = createFakeDom({
    srs: JSON.stringify({
      advocate: { iv: 0, e: 2.5, ease: 2.5, due: 0, r: 0, wCnt: 0, star: true, g: 1 },
    }),
  }, { fullWords: true });
  envFull.ctx.go("wrong");
  // Inject a synthetic col-only keyword on advocate to verify x.col path directly
  vm.runInContext(`WORD_MAP.get("advocate").col = ["unique_col_probe_xyz"];`, envFull.ctx);
  envFull.ctx.onWrongSearch("unique_col_probe_xyz", true);
  assert.equal(vm.runInContext("filteredWrong.length", envFull.ctx), 1);

  // 4) Dark mode primary .btn high contrast rule & non-wrapping Diagnosis/FSRS drawer styling
  assert.match(htmlRaw, /html\.dark \.btn:not\(\.ghost\):not\(\.subtle\):not\(\.danger\)\{background:#2563EB/);
  assert.match(htmlRaw, /class="cf-btn nw"[^>]*>捞回 /);
  assert.match(htmlRaw, /grid-template-columns:repeat\(4,1fr\)/);
});



test("到期复习为空不打开新词、不替换已暂停的队列，跨天仍能恢复", () => {
  const { ctx, store, elements } = createFakeDom();
  ctx.start(true);
  ctx.grade(2);
  ctx.switchStudyMode("type");
  const saved = store.get("cet6_sess");
  assert.equal(JSON.parse(saved).mode, "type");
  ctx.pauseStudy();
  vm.runInContext('__day = "previous day"; checkDay()', ctx);
  ctx.startReviewOnly();
  assert.equal(ctx.page, "home");
  assert.equal(store.get("cet6_sess"), saved);
  assert.match(elements.get("main").innerHTML, /继续上次进度/);
  const cold = createFakeDom(Object.fromEntries(store));
  cold.ctx.resumeSession();
  assert.equal(vm.runInContext("Q[qi].w", cold.ctx), JSON.parse(saved).words[1]);
  assert.equal(cold.ctx.mode, "type");
  assert.equal(cold.ctx.todayNewCount(), 1);
});

test("旧队列缺词按原位置恢复，跟练不二次调度，非法游标不进入学习页", () => {
  const d = {
    words: ["obsolete", "ABANDON", "removed", "ability", "abandon"],
    qi: 2, doneCnt: 2, outcomes: [2, 0], relearn: ["ABANDON"], sessionWrong: ["abandon"],
    tier: "unknown", mode: "bad", combo: "broken",
  };
  const { ctx, store } = createFakeDom({
    cet6_sess: JSON.stringify(d),
    srs: JSON.stringify({ abandon: { iv: 0, r: 1, g: 0, s: 0.2, due: Date.now() + 600000 } }),
  });
  const before = JSON.stringify(ctx.S.abandon);
  ctx.resumeSession();
  assert.equal(vm.runInContext("Q[qi].w", ctx), "ability");
  assert.equal(vm.runInContext("sessionOutcomes.join()", ctx), "0");
  ctx.grade(2);
  assert.equal(vm.runInContext("Q[qi].w", ctx), "abandon");
  ctx.grade(2);
  assert.equal(JSON.stringify(ctx.S.abandon), before);
  for (const qi of [-1, 1.1, "2", 5, 42]) {
    store.set("cet6_sess", JSON.stringify({ ...d, qi }));
    assert.equal(ctx.loadSavedSession(), null);
  }
});

test("会话单键写满时在内存保留最新位置，恢复写入后可冷启动", () => {
  const { ctx, setThrowOnSetKeys, store, elements } = createFakeDom();
  ctx.start(true);
  ctx.grade(0);
  setThrowOnSetKeys(["cet6_sess"]);
  ctx.grade(2);
  ctx.pauseStudy();
  assert.match(elements.get("toast-root").firstChild.textContent, /仅在当前页面/);
  assert.equal(ctx.loadSavedSession().qi, 2);
  ctx.resumeSession();
  setThrowOnSetKeys([]);
  ctx.pauseStudy();
  const cold = createFakeDom(Object.fromEntries(store));
  assert.equal(cold.ctx.loadSavedSession().qi, 2);
  assert.equal(cold.ctx.loadSavedSession().rl.length, 1);
});

test("跨词库评分及隔日撤销使用原日期，连续插入跟练能逐次回退", () => {
  const { ctx } = createFakeDom();
  const original = new Date().toDateString();
  vm.runInContext('initStudyQueue([WORD_MAP.get("absent")])', ctx);
  ctx.grade(0);
  ctx.grade(0);
  assert.equal(ctx.H[original + "_B"], 2);
  assert.equal(ctx.H[original + "_C"], undefined);
  assert.equal(ctx.todayNewCount("B"), 1);
  assert.equal(vm.runInContext("Q.length", ctx), 3);
  ctx.Date = class extends Date { toDateString() { return "next day"; } };
  ctx.H["next day"] = 4;
  ctx.prevWord();
  assert.equal(vm.runInContext("Q.length", ctx), 2);
  assert.equal(ctx.H[original], 1);
  assert.equal(ctx.S.absent.r, 1);
  ctx.prevWord();
  assert.equal(vm.runInContext("Q.length", ctx), 1);
  assert.equal(ctx.S.absent, undefined);
  assert.equal(ctx.H[original], undefined);
  assert.equal(ctx.H[original + "_new_B"], undefined);
  assert.equal(ctx.H["next day"], 4);
});

test("随身听提前巩固不增加到期计数，真正到期只计一次", () => {
  const { ctx } = createFakeDom();
  ctx.S.abandon = ctx.next(null, 2);
  ctx.S.ability = { ...ctx.next(null, 2), due: 1 };
  vm.runInContext('commuteList=pool("C");commuteIdx=0', ctx);
  ctx.commuteGrade(2);
  assert.equal(ctx.todayRevCount(), 0);
  ctx.commuteGrade(2);
  assert.equal(ctx.todayRevCount(), 1);
  assert.equal(ctx.todayNewCount(), 0);
});

test("导入旧备份时规范大小写并保留未知词，翻译统计删除失败则回滚", () => {
  const prior = { srs: "{}", dstat: JSON.stringify({ ok: 3, fuzzy: 0, bad: 1 }) };
  const { ctx, store } = createFakeDom(prior, { fullWords: true });
  const record = { iv: 2, reps: 4, lapses: 1, due: 1 };
  const payload = JSON.stringify({ srs: { unesco: record, retiredWord: record } });
  const remove = ctx.localStorage.removeItem;
  ctx.localStorage.removeItem = (key) => { if (key !== "dstat") remove(key); };
  assert.equal(ctx.importP(payload), true);
  assert.equal(ctx.confirmImportP(), false);
  assert.equal(store.get("srs"), prior.srs);
  assert.equal(store.get("dstat"), prior.dstat);
  assert.equal(ctx.S.UNESCO, undefined);
  ctx.localStorage.removeItem = remove;
  assert.equal(ctx.importP(payload), true);
  assert.equal(ctx.confirmImportP(), true);
  assert.equal(ctx.S.UNESCO.r, 4);
  assert.equal(ctx.S.retiredWord.wCnt, 1);
  const cold = createFakeDom(Object.fromEntries(store), { fullWords: true });
  assert.equal(cold.ctx.S.UNESCO.r, 4);
});


test("断网和关闭联网时只用本地英语音色，旧朗读回调不清掉新发音", () => {
  const { ctx, audioCreated, elements } = createFakeDom();
  const spoken = [];
  ctx.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  ctx.speechSynthesis = {
    cancel() {},
    getVoices: () => [
      { lang: "en-US", localService: false }, { lang: "zh-CN", localService: true },
      { lang: "en-GB", localService: true },
    ],
    speak: (u) => spoken.push(u),
  };
  ctx.navigator.onLine = false;
  ctx.play("ability");
  ctx.playLongSentence("Do your best.");
  ctx.navigator.onLine = true;
  ctx.CFG.onlineAudio = false;
  ctx.playTts("absent");
  assert.equal(spoken.length, 3);
  assert.ok(spoken.every((u) => u.voice.localService && u.lang === "en-GB"));
  spoken[0].onerror();
  spoken[1].onend();
  assert.equal(vm.runInContext("currentPlayingKey", ctx), "absent");
  ctx.speechSynthesis.getVoices = () => [{ lang: "en-US", localService: false }];
  ctx.play("ability");
  assert.match(elements.get("toast-root").firstChild.textContent, /离线英语语音/);
  assert.equal(spoken.length, 3);
  assert.deepEqual(audioCreated, []);
});

test("被打断的在线请求不能抢播，超时切换系统语音前停止例句，评分结束旧音频", async () => {
  const { ctx } = createFakeDom();
  const clips = [], spoken = [], timers = [];
  ctx.Audio = class {
    constructor() { clips.push(this); }
    play() { return new Promise((_, reject) => { this.reject = reject; }); }
    pause() { this.paused = true; }
  };
  ctx.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  ctx.speechSynthesis = { cancel() {}, speak: (u) => spoken.push(u.text) };
  ctx.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  ctx.playTts("abandon");
  ctx.play("ability");
  clips[0].reject(new Error("aborted"));
  await Promise.resolve();
  assert.equal(clips[0].paused, true);
  assert.deepEqual(spoken, []);
  ctx.playLongSentence("Never abandon hope.");
  timers.find((t) => t.ms === 4500).fn();
  assert.equal(clips[2].paused, true);
  assert.deepEqual(spoken, ["Never abandon hope."]);
  ctx.start(true);
  ctx.play("abandon");
  ctx.grade(2);
  assert.equal(clips[3].paused, true);
});

test("长队列进度语义和高亮一致，选错时提供非颜色反馈", () => {
  const { ctx, elements } = createFakeDom();
  const progress = ctx.renderSegProgress(1200, 1101, []);
  assert.match(progress, /role="progressbar".*aria-valuemax="1200" aria-valuenow="1101"/);
  assert.equal(progress.match(/s-cur/g)?.length, 1);
  ctx.setMode("quiz");
  ctx.start(true);
  ctx.pick((vm.runInContext("Q[qi]._ans", ctx) + 1) % 4);
  assert.match(elements.get("main").innerHTML, /aria-label="正确答案/);
  assert.match(elements.get("main").innerHTML, /aria-label="所选错误答案/);
});

test("Android 美音按原生索引规则与每个词唯一匹配，文件具有 MP3 头", () => {
  const { ctx } = createFakeDom({}, { fullWords: true });
  const dir = path.resolve(__dirname, "../app/src/main/assets/audio/us");
  const key = (s) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const words = vm.runInContext("WORD_LIST", ctx);
  const expected = new Set(words.map((w) => key(w.w)));
  assert.equal(expected.size, words.length);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".mp3"));
  assert.equal(files.length, expected.size);
  for (const name of files) {
    assert.ok(expected.delete(key(name.slice(0, -4))), name);
    const raw = fs.readFileSync(path.join(dir, name));
    assert.ok(raw.length > 3 && (raw.toString("ascii", 0, 3) === "ID3" ||
      (raw[0] === 0xff && (raw[1] & 0xe0) === 0xe0)), name);
  }
  assert.equal(expected.size, 0);
});

const logKey = "cet6_attempt";
const snapshot = ctx => JSON.stringify(vm.runInContext(
  "[S,H,qi,doneCnt,combo,maxCombo,Q.map(w=>w.w),sessionOutcomes,sessionWrong.map(w=>w.w),[...relearnSet],historyStack.length]", ctx));
const restart = (env, options) => createFakeDom(Object.fromEntries(env.store), options);

test("评分日志写入失败或静默丢写不跳题，重试只确认一次", () => {
  for (const silent of [false, true]) {
    const { ctx, store, elements } = createFakeDom();
    ctx.start(true);
    const before = snapshot(ctx);
    const write = ctx.localStorage.setItem;
    ctx.localStorage.setItem = (k, v) => {
      if (k !== logKey) return write(k, v);
      if (!silent) throw new Error("quota");
    };
    ctx.grade(2);
    assert.equal(snapshot(ctx), before);
    for (const k of [logKey, "hist", "srs", "cet6_sess"]) assert(!store.has(k));
    assert.match(elements.get("save-fail-bar").innerHTML, /重试保存/);
    ctx.killWord();
    assert.equal(snapshot(ctx), before);
    ctx.localStorage.setItem = write;
    assert.equal(ctx.retryAttempt(), true);
    const after = snapshot(ctx);
    assert.equal(ctx.S.abandon.r, 1);
    assert.equal(ctx.loadSavedSession().qi, 1);
    assert.equal(ctx.retryAttempt(), false);
    assert.equal(snapshot(ctx), after);
  }
});

test("评级中断逐键回放，核心键写失败、冷启仍失败或同一日志重复回放均不重复调度", () => {
  for (const key of ["srs", "hist", "cet6_sess"]) {
    const env = createFakeDom();
    const { ctx, store, setThrowOnSetKeys } = env;
    ctx.start(true);
    ctx.grade(0);
    const before = snapshot(ctx);
    setThrowOnSetKeys([key]);
    ctx.grade(2);
    const raw = store.get(logKey);
    const log = JSON.parse(raw);
    assert(log.id && log.baseId && !log.session.words);
    assert.equal(log.word, "ability");
    assert.equal(log.session.qi, 2);
    assert.deepEqual(log.session.relearn, ["abandon"]);
    assert.equal(snapshot(ctx), before);
    ctx.grade(0);
    ctx.prevWord();
    ctx.killWord();
    ctx.confirmReset();
    ctx.save();
    assert.equal(ctx.retryAttempt(), false);
    assert.equal(store.get(logKey), raw);
    assert.equal(snapshot(ctx), before);

    const blocked = restart(env, { throwOnSetKeys: [key] });
    assert.equal(blocked.ctx.saveFailed, true);
    assert.match(blocked.elements.get("main").innerHTML, /暂停/);
    blocked.ctx.start(true);
    blocked.ctx.grade(2);
    assert.equal(blocked.store.get(logKey), raw);
    blocked.setThrowOnSetKeys([]);
    assert.equal(blocked.ctx.retryAttempt(), true);
    assert.equal(blocked.ctx.saveFailed, false);

    const cold = restart(env);
    const after = cold.ctx;
    const day = new Date().toDateString();
    assert.equal(after.H[day], 2);
    assert.equal(after.todayNewCount("C"), 2);
    assert.equal(after.S.ability.r, 1);
    assert.equal(after.S.ability.lr, log.state.lr);
    assert.equal(after.S.ability.due, log.state.due);
    assert.equal(after.loadSavedSession().qi, 2);
    assert.equal(after.loadSavedSession().rl.length, 1);
    assert(!cold.store.has(logKey));
    cold.store.set(logKey, raw);
    const twice = restart(cold);
    assert(!twice.store.has(logKey));
    setThrowOnSetKeys([]);
    assert.equal(ctx.retryAttempt(), true);
    for (const k of ["srs", "hist", "cet6_sess"]) {
      assert.equal(twice.store.get(k), store.get(k), key + " 重放 " + k);
      assert.equal(blocked.store.get(k), store.get(k), key + " 冷启重试 " + k);
    }
    ctx.resumeSession();
    ctx.grade(2);
    assert.equal(ctx.S.abandon.r, 1, "跟练不能重复写 FSRS");
    assert.equal(ctx.H[day], 3);
    assert.equal(ctx.todayNewCount(), 2);
    assert(!store.has("cet6_sess"));
  }
});

test("斩词及跨日撤销中断保留栈与原日期，零进度删除会话也须校验", () => {
  const env = createFakeDom();
  const { ctx, store, setThrowOnSetKeys } = env;
  ctx.start(true);
  const initial = snapshot(ctx);
  setThrowOnSetKeys(["hist"]);
  ctx.killWord();
  assert.equal(snapshot(ctx), initial);
  const cold = restart(env);
  assert.equal(cold.ctx.S.abandon.iv, 30);
  assert.equal(cold.ctx.todayNewCount(), 1);
  setThrowOnSetKeys([]);
  ctx.retryAttempt();
  ctx.Date = class extends Date { toDateString() { return "tomorrow"; } };
  const graded = snapshot(ctx);
  const remove = ctx.localStorage.removeItem;
  ctx.localStorage.removeItem = k => { if (k !== "cet6_sess") remove(k); };
  ctx.prevWord();
  assert.equal(snapshot(ctx), graded);
  const undo = JSON.parse(store.get(logKey));
  assert.equal(undo.state, null);
  assert.equal(undo.session, null);
  assert(!("tomorrow" in undo.hist));
  const restored = restart(env);
  assert.equal(restored.ctx.S.abandon, undefined);
  assert.equal(restored.ctx.todayNewCount(), 0);
  assert.equal(restored.ctx.loadSavedSession(), null);
  ctx.localStorage.removeItem = remove;
  assert(ctx.retryAttempt());
  assert.equal(snapshot(ctx), initial);
  assert(!store.has(logKey));
});

test("最后一词清会话或清日志失败，冷启完成结算且不恢复旧卡", () => {
  for (const key of ["cet6_sess", logKey]) {
    const env = createFakeDom();
    const { ctx, store, elements } = env;
    ctx.start(true);
    ctx.grade(2);
    const before = snapshot(ctx);
    const remove = ctx.localStorage.removeItem;
    ctx.localStorage.removeItem = k => { if (k === key) throw new Error("remove"); remove(k); };
    ctx.grade(2);
    assert.equal(snapshot(ctx), before);
    assert.doesNotMatch(elements.get("main").innerHTML, /本组训练完成/);
    assert.equal(JSON.parse(store.get(logKey)).session, null);
    const cold = restart(env);
    assert(!cold.store.has(logKey));
    assert.equal(cold.ctx.loadSavedSession(), null);
    assert.equal(cold.ctx.S.ability.r, 1);
    assert.equal(cold.ctx.todayNewCount(), 2);
    ctx.localStorage.removeItem = remove;
    assert(ctx.retryAttempt());
    assert.match(elements.get("main").innerHTML, /本组训练完成/);
    assert(!store.has(logKey));
  }
});

test("随身听静默丢写被发现，保留已暂停的学习队列，复习次数仅加一", () => {
  const old = { iv: 4, due: 1, r: 2, wCnt: 0 };
  const env = createFakeDom({ srs: JSON.stringify({ absent: old }) });
  const { ctx, store } = env;
  ctx.start(true);
  ctx.grade(2);
  ctx.pauseStudy();
  const paused = store.get("cet6_sess");
  vm.runInContext('commuteList=[WORD_MAP.get("absent"),WORD_MAP.get("ability")];commuteIdx=0', ctx);
  const write = ctx.localStorage.setItem;
  ctx.localStorage.setItem = (k, v) => { if (k !== "hist") write(k, v); };
  ctx.commuteGrade(2);
  ctx.commuteGrade(1);
  assert.equal(vm.runInContext("commuteIdx", ctx), 0);
  assert.equal(ctx.S.absent.r, 2);
  assert(!("session" in JSON.parse(store.get(logKey))));
  const cold = restart(env);
  assert.equal(cold.store.get("cet6_sess"), paused);
  assert.equal(cold.ctx.todayRevCount("B"), 1);
  assert.equal(cold.ctx.S.absent.r, 3);
  ctx.localStorage.setItem = write;
  assert(ctx.retryAttempt());
  assert.equal(vm.runInContext("commuteIdx", ctx), 1);
  assert.equal(ctx.todayRevCount("B"), 1);
  assert.equal(store.get("cet6_sess"), paused);
});

test("损坏保护与无效日志均拒绝覆盖，单次日志不包含无关词条和历史", () => {
  const protectedEnv = createFakeDom({ hist: "{bad" }, { throwOnSetKeys: ["*"] });
  protectedEnv.setThrowOnSetKeys([]);
  protectedEnv.ctx.start(true);
  protectedEnv.ctx.grade(2);
  assert.equal(protectedEnv.store.get("hist"), "{bad");
  assert(!protectedEnv.store.has(logKey));
  assert(!protectedEnv.store.has("srs"));
  const env = createFakeDom({
    hist: JSON.stringify({ priorDay: 80 }),
    srs: JSON.stringify({ unrelated: { iv: 1, r: 2 } }),
  });
  env.ctx.start(true);
  env.setThrowOnSetKeys(["srs"]);
  env.ctx.grade(2);
  const raw = env.store.get(logKey);
  assert.doesNotMatch(raw, /priorDay|unrelated/);
  const damaged = createFakeDom({ [logKey]: raw, srs: "{bad" });
  assert.equal(damaged.store.get("srs"), "{bad");
  assert.equal(damaged.store.get(logKey), raw);
  const invalid = createFakeDom({ [logKey]: "{bad", hist: '{"priorDay":80}' });
  assert.equal(invalid.ctx.retryAttempt(), false);
  assert.equal(invalid.store.get(logKey), "{bad");
  assert.equal(invalid.store.get("hist"), '{"priorDay":80}');
});

test("收藏重学及连续跟练中断时只插入一次，撤销能恢复上一个游标和跟练集合", () => {
  const env = createFakeDom();
  const { ctx, store, setThrowOnSetKeys } = env;
  vm.runInContext('initStudyQueue([WORD_MAP.get("abandon")])', ctx);
  setThrowOnSetKeys(["cet6_sess"]);
  ctx.starAndLapse("abandon");
  assert.equal(ctx.S.abandon, undefined);
  const first = restart(env);
  assert.equal(first.ctx.S.abandon.star, true);
  assert.equal(first.ctx.S.abandon.wCnt, 1);
  assert.equal(first.ctx.loadSavedSession().restored.length, 2);
  setThrowOnSetKeys([]);
  ctx.retryAttempt();

  setThrowOnSetKeys(["hist"]);
  ctx.grade(0);
  const again = restart(env);
  assert.equal(again.ctx.S.abandon.r, 1);
  assert.equal(again.ctx.S.abandon.wCnt, 1);
  assert.equal(again.ctx.loadSavedSession().restored.length, 3);
  assert.equal(again.ctx.loadSavedSession().qi, 2);
  setThrowOnSetKeys([]);
  ctx.retryAttempt();
  setThrowOnSetKeys(["cet6_sess"]);
  ctx.prevWord();
  assert.equal(vm.runInContext("qi", ctx), 2);
  const undone = restart(env);
  assert.equal(undone.ctx.loadSavedSession().qi, 1);
  assert.equal(undone.ctx.loadSavedSession().restored.length, 2);
  assert.deepEqual(Array.from(undone.ctx.loadSavedSession().rl), ["abandon"]);
  setThrowOnSetKeys([]);
  ctx.retryAttempt();
  ctx.prevWord();
  assert.equal(ctx.S.abandon.star, true);
  assert.equal(ctx.S.abandon.r, 0);
  assert.equal(ctx.todayNewCount(), 0);
  assert(!store.has(logKey));
});

test("整合回归：草稿与选项顺序恢复、慢听原生桥、内置离线包状态、导入校验与 prototype 单词兼容", () => {
  // 1) Dictation draft checkpoint & restore
  const env = createFakeDom();
  const { ctx, store } = env;
  vm.runInContext('mode="dict";safeSet("mode","dict");', ctx);
  ctx.start(true);
  vm.runInContext('typed="ab";hintLv=1;dictPeek=true;checkpointStudy();', ctx);
  const rawSess = JSON.parse(store.get("cet6_sess"));
  assert.equal(rawSess.draft.typed, undefined);
  assert.equal(rawSess.draft.input, "ab");
  assert.equal(rawSess.draft.peek, true);
  const cold = createFakeDom(Object.fromEntries(store));
  const sv = cold.ctx.loadSavedSession();
  assert.equal(sv.draft.typed, "ab");
  assert.equal(sv.draft.hint, 1);
  assert.equal(sv.draft.peek, true);
  cold.ctx.resumeSession();
  assert.equal(vm.runInContext("typed", cold.ctx), "ab");
  assert.equal(vm.runInContext("dictPeek", cold.ctx), true);

  // 2) Android playSlow & bundled sentence pack UI
  let slowWord = "";
  const nativeEnv = createFakeDom({}, {
    AndroidAudio: {
      play: () => true,
      playSlow: (w) => { slowWord = w; return true; },
      downloadPack: () => {},
      packStatus: () => JSON.stringify({ state: "done", ready: true, bundled: true, count: 6081, percent: 100 }),
      packCount: () => 6081,
    },
  });
  nativeEnv.ctx.play("abandon", true);
  assert.equal(slowWord, "abandon");
  nativeEnv.ctx.go("set");
  assert.match(nativeEnv.elements.get("main").innerHTML, /已内置全部例句和单词/);
  assert.equal(nativeEnv.elements.get("main").innerHTML.includes("downloadSentPack()"), false);

  // 3) Import validation rejects schema version / bad tier / bad mode / non-int dstat, allows real word "prototype"
  const impEnv = createFakeDom({}, { fullWords: true });
  const real = { ability: { iv: 1, r: 1 } };
  for (const bad of [
    { srs: real, v: 42 },
    { srs: real, schemaVersion: 3 },
    { srs: real, mode: "other" },
    { srs: real, tier: "unsupported" },
    { srs: real, dstat: { ok: 1.5, fuzzy: 0, bad: 0 } },
  ]) {
    assert.equal(impEnv.ctx.importP(JSON.stringify(bad)), false);
  }
  assert.equal(impEnv.ctx.importP(JSON.stringify({ srs: { prototype: { iv: 2, r: 1, due: 1 } } })), true);
  assert.equal(impEnv.ctx.confirmImportP(), true);
  assert.equal(impEnv.ctx.S.prototype.r, 1);

  // 4) All sentence_patch MP3 files have valid MP3 headers
  const patchDir = path.resolve(__dirname, "../app/src/main/assets/sentence_patch");
  const patches = fs.readdirSync(patchDir).filter((f) => f.endsWith(".mp3"));
  assert.equal(patches.length, 18);
  for (const name of patches) {
    const buf = fs.readFileSync(path.join(patchDir, name));
    assert(buf.length >= 3500, `patch too small: ${name}`);
    assert((buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) || (buf[0] === 0xff && buf[1] >= 0xe0), `invalid MP3 header: ${name}`);
  }
});

test("Android 专属爱丽丝壁纸：网页端隐藏且零文件占用，原生端默认启用并渲染预设", () => {
  const androidWall = path.resolve(__dirname, "../app/src/main/assets/wallpaper_default.png");
  const webWall = path.resolve(__dirname, "../docs/wallpaper_default.png");
  assert.equal(fs.existsSync(androidWall), true);
  assert.equal(fs.existsSync(webWall), false);
  const pngHead = fs.readFileSync(androidWall).subarray(0, 8);
  assert.deepEqual([...pngHead], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  // Web mode: no aerith preset, fallback safely if imported
  const webEnv = createFakeDom({ cfg: JSON.stringify({ wall: "aerith" }) });
  assert.equal(webEnv.ctx.wallBg(), "");
  webEnv.ctx.go("set");
  assert.equal(webEnv.elements.get("main").innerHTML.includes("爱丽丝"), false);
  assert.equal(webEnv.elements.get("main").innerHTML.includes("wallpaper_default.png"), false);

  // Android fresh install: defaults to aerith and activates glass mode
  const nativeEnv = createFakeDom({}, {
    AndroidAudio: {
      hasDefaultWallpaper: () => true,
      play: () => true,
      packStatus: () => JSON.stringify({ state: "idle", ready: false, bundled: false, count: 0, percent: 0 }),
      packCount: () => 0,
      downloadPack: () => {},
    },
  });
  assert.equal(nativeEnv.ctx.CFG.wall, "aerith");
  assert.match(nativeEnv.ctx.wallBg(), /file:\/\/\/android_asset\/wallpaper_default\.png/);
  nativeEnv.ctx.go("set");
  assert.match(nativeEnv.elements.get("main").innerHTML, /爱丽丝/);

  // Android existing user config: respects user choice
  const existingEnv = createFakeDom({ cfg: JSON.stringify({ wall: "mint" }) }, {
    AndroidAudio: { hasDefaultWallpaper: () => true },
  });
  assert.equal(existingEnv.ctx.CFG.wall, "mint");
});

test("目标分与参考起点分：默认值、边界裁剪、base<target 约束、导入白名单与老备份兼容", () => {
  // 1) Fresh config defaults
  const fresh = createFakeDom();
  assert.equal(fresh.ctx.CFG.targetScore, 550);
  assert.equal(fresh.ctx.CFG.baseScore, 400);
  assert.ok(fresh.ctx.CFG.baseScore < fresh.ctx.CFG.targetScore);

  // 2) Legacy backup without targetScore/baseScore falls back cleanly
  const legacyEnv = createFakeDom({ cfg: JSON.stringify({ daily: 25, theme: "light" }) });
  assert.equal(legacyEnv.ctx.CFG.targetScore, 550);
  assert.equal(legacyEnv.ctx.CFG.baseScore, 400);
  assert.equal(legacyEnv.ctx.importP(JSON.stringify({ srs: { ability: { iv: 2, r: 1, due: 1 } }, cfg: { daily: 30 } })), true);
  assert.equal(legacyEnv.ctx.confirmImportP(), true);
  assert.equal(legacyEnv.ctx.CFG.daily, 30);
  assert.equal(legacyEnv.ctx.CFG.targetScore, 550);
  assert.equal(legacyEnv.ctx.CFG.baseScore, 400);

  // 3) Out-of-bounds values clamped & baseScore < targetScore always enforced
  const clamped = createFakeDom({ cfg: JSON.stringify({ targetScore: 999, baseScore: 10 }) });
  assert.equal(clamped.ctx.CFG.targetScore, 710);
  assert.equal(clamped.ctx.CFG.baseScore, 200);
  const inverted = createFakeDom({ cfg: JSON.stringify({ targetScore: 425, baseScore: 520 }) });
  assert.equal(inverted.ctx.CFG.targetScore, 425);
  assert.equal(inverted.ctx.CFG.baseScore, 400);
  assert.ok(inverted.ctx.CFG.baseScore < inverted.ctx.CFG.targetScore);

  // 4) Invalid non-numeric values fall back safely
  const badTypes = createFakeDom({ cfg: JSON.stringify({ targetScore: "600px", baseScore: null }) });
  assert.equal(badTypes.ctx.CFG.targetScore, 550);
  assert.equal(badTypes.ctx.CFG.baseScore, 400);

  // 5) Import validation: valid target/base accepted, invalid ignored, inverted base fixed
  const imp = createFakeDom();
  assert.equal(imp.ctx.importP(JSON.stringify({
    srs: { ability: { iv: 2, r: 1, due: 1 } },
    cfg: { targetScore: 600, baseScore: 430 },
  })), true);
  assert.equal(imp.ctx.confirmImportP(), true);
  assert.equal(imp.ctx.CFG.targetScore, 600);
  assert.equal(imp.ctx.CFG.baseScore, 430);

  assert.equal(imp.ctx.importP(JSON.stringify({
    srs: { ability: { iv: 2, r: 1, due: 1 } },
    cfg: { targetScore: 100, baseScore: 900 },
  })), true);
  assert.equal(imp.ctx.confirmImportP(), true);
  assert.equal(imp.ctx.CFG.targetScore, 600);
  assert.equal(imp.ctx.CFG.baseScore, 430);

  assert.equal(imp.ctx.importP(JSON.stringify({
    srs: { ability: { iv: 2, r: 1, due: 1 } },
    cfg: { targetScore: 425, baseScore: 425 },
  })), true);
  assert.equal(imp.ctx.confirmImportP(), true);
  assert.equal(imp.ctx.CFG.targetScore, 425);
  assert.equal(imp.ctx.CFG.baseScore, 400);

  // 6) Setter persistence & live diagnostics rendering without hardcoded 345/600
  const uiEnv = createFakeDom();
  uiEnv.ctx.go("stat");
  assert.match(uiEnv.elements.get("main").innerHTML, /六级 <span id="stat-score-title-num">550<\/span> 分词汇战力诊断/);
  assert.equal(uiEnv.elements.get("main").innerHTML.includes("基线 345"), false);
  uiEnv.ctx.setTargetScore(600);
  assert.equal(uiEnv.ctx.CFG.targetScore, 600);
  assert.equal(JSON.parse(uiEnv.store.get("cfg")).targetScore, 600);
  uiEnv.ctx.setTargetScore(425);
  assert.equal(uiEnv.ctx.CFG.targetScore, 425);
  assert.ok(uiEnv.ctx.CFG.baseScore < 425);
  uiEnv.ctx.setBaseScore(600);
  assert.equal(uiEnv.ctx.CFG.baseScore, 424);
  const ms425 = uiEnv.ctx.buildScoreMilestones(400, 425);
  assert.equal(ms425[0].v, 400);
  assert.equal(ms425.at(-1).v, 425);
  const ms600 = uiEnv.ctx.buildScoreMilestones(400, 600);
  assert.equal(ms600[0].v, 400);
  assert.equal(ms600.at(-1).v, 600);
  assert.ok(ms600.some((n) => n.v === 425));
  uiEnv.ctx.go("set");
  assert.match(uiEnv.elements.get("main").innerHTML, /id="set-target-slider"/);
  assert.match(uiEnv.elements.get("main").innerHTML, /id="set-base-slider"/);
});
