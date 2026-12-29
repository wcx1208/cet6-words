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
      appendChild() {},
      removeChild() {},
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
  const audioInstances = [];

  class FakeAudio {
    constructor(src) {
      this.src = src;
      this.playbackRate = 1;
      audioCreated.push(src);
      audioInstances.push(this);
    }
    play() {
      if (typeof options.onAudioPlay === "function") {
        return options.onAudioPlay(this);
      }
      return Promise.resolve();
    }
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
    navigator: options.navigator || { clipboard: null },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener(ev, fn) {
      if (!listeners.has("win:" + ev)) listeners.set("win:" + ev, []);
      listeners.get("win:" + ev).push(fn);
    },
    removeEventListener() {},
    scrollTo: () => {},
    AndroidAudio: options.AndroidAudio || null,
    speechSynthesis: options.speechSynthesis || undefined,
    SpeechSynthesisUtterance: options.SpeechSynthesisUtterance || undefined,
  };
  sandbox.window = sandbox;

  const ctx = vm.createContext(sandbox);
  // Load minimal sample WORDS unless fullWords requested
  if (options.fullWords) {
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
    audioInstances,
    listeners,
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

test("v3.8.2 版本一致性、首项异常快照保留与无遮挡样式检查", () => {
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
    assert.match(ktRaw, /AUDIOFOCUS_LOSS_TRANSIENT/);
    assert.match(ktRaw, /seenEntries\.add\(safeName\)/);
    assert.equal([...ktRaw.matchAll(/[\u3000\u00a0\u2000-\u200f\u202f\u205f\ufeff]/g)].length, 0);
  }
  if (fs.existsSync(gradlePath)) {
    const gRaw = fs.readFileSync(gradlePath, "utf8");
    assert.match(gRaw, /versionCode\s*=\s*31/);
    assert.match(gRaw, /versionName\s*=\s*"3\.8\.2"/);
    assert.match(gRaw, /destinationDir\.mkdirs\(\)/);
    assert.match(gRaw, /dependsOn\(syncWebDocs\)/);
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
  let callCount = 0;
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
});

test("Wave 3: docs/data.js 与 6,081 真人美音资产全量完整性回归检查", () => {
  assert.equal(
    [...dataRaw.matchAll(/[\u3000\u00a0\u2000-\u200f\u202f\u205f\ufeff]/g)].length,
    0,
    "docs/data.js must contain zero special Unicode spaces"
  );

  const { ctx } = createFakeDom({}, { fullWords: true });
  const words = vm.runInContext("WORDS", ctx);
  assert.equal(words.length, 6081);

  const lowerSet = new Set();
  const wordMap = new Map();
  for (const w of words) {
    const lw = w.w.toLowerCase();
    lowerSet.add(lw);
    wordMap.set(lw, w);
  }
  assert.equal(lowerSet.size, 6081, "All 6,081 headwords must be unique case-insensitively");

  // [1531] Automatically -> automatically, [1961] mast clean sentence fixed
  assert.equal(words[1531].w, "automatically");
  assert.equal(words[1961].w, "mast");
  assert.match(words[1961].ex, /sailor climbed to the top of the mast/i);
  assert.doesNotMatch(words[1961].ex, /master/i);

  const nsfwRe = /\b(Marc Dorcel|Abo|Zergling|Lays|Aigo|Vedio|Cavs|peckerwood)\b/i;
  let badIpa = 0;
  let brokenCf = 0;
  let selfCf = 0;
  let clozeMiss = 0;
  for (const w of words) {
    if (w.n) {
      assert.equal(nsfwRe.test(w.n), false, `NSFW/garbage regression in ${w.w}: ${w.n}`);
    }
    if (w.i && /[':,]|ɒ[:ː]/.test(w.i)) {
      badIpa++;
    }
    if (Array.isArray(w.cf)) {
      for (const [cw] of w.cf) {
        const clw = String(cw).toLowerCase();
        if (!wordMap.has(clw)) brokenCf++;
        if (clw === w.w.toLowerCase()) selfCf++;
      }
    }
    if (w.ex) {
      const clozeHtml = ctx.makeCloze(w.ex, w.w, false);
      if (!clozeHtml.includes("cloze-blank")) clozeMiss++;
    }
  }
  assert.equal(badIpa, 0, "Zero ASCII IPA apostrophe/colon/comma or invalid ɒ: allowed");
  assert.equal(brokenCf, 0, "Zero broken cf references allowed");
  assert.equal(selfCf, 0, "Zero self cf references allowed");
  assert.equal(clozeMiss, 0, "100% makeCloze match required across all example sentences");

  // Audio asset 1-to-1 check with MainActivity.kt audioKey contract
  const audioDir = path.resolve(__dirname, "../app/src/main/assets/audio/us");
  const mp3Files = fs.readdirSync(audioDir).filter((f) => f.endsWith(".mp3"));
  assert.equal(mp3Files.length, 6081);
  assert.equal(mp3Files.includes("core.mp3"), true);
  assert.equal(mp3Files.includes("automatically.mp3"), true);
  assert.equal(mp3Files.includes("CORE.mp3"), false);
  assert.equal(mp3Files.includes("Automatically.mp3"), false);

  const audioKey = (s) =>
    String(s).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const mp3KeySet = new Set(mp3Files.map((f) => audioKey(f.slice(0, -4))));
  assert.equal(mp3KeySet.size, 6081);
  for (const w of words) {
    assert.equal(mp3KeySet.has(audioKey(w.w)), true, `Missing MP3 for headword: ${w.w}`);
  }
});

test("Wave 3: parseNote() 全量 6,081 词结构化解析无泄露且 w.col 精确去重", () => {
  const { ctx } = createFakeDom({}, { fullWords: true });
  const words = vm.runInContext("WORDS", ctx);
  const byW = new Map(words.map((w) => [w.w, w]));

  let leakedJin = 0;
  let leakedPhrase = 0;
  const dupPrefixWords = [];
  let polyCount = 0;
  let synCount = 0;
  let rootCount = 0;

  for (const w of words) {
    const pn = ctx.parseNote(w);
    if (pn.cols.some((c) => /近[:：]/.test(c)) || /近[:：]/.test(pn.root)) leakedJin++;
    if (pn.cols.some((c) => /^短语[:：]/.test(c)) || /短语[:：]/.test(pn.root)) leakedPhrase++;
    if (pn.poly) polyCount++;
    if (pn.syns.length) synCount++;
    if (pn.root) rootCount++;
    if (pn.cols.length > 1) {
      const enHeads = pn.cols
        .map((c) => c.split(/[\u4e00-\u9fff—–]/)[0].trim().toLowerCase())
        .filter(Boolean);
      if (new Set(enHeads).size < enHeads.length) {
        dupPrefixWords.push(`${w.w}: ${JSON.stringify(pn.cols)}`);
      }
    }
  }
  assert.equal(leakedJin, 0, "Zero 近: tag leaked into cols or root");
  assert.equal(leakedPhrase, 0, "Zero 短语: prefix leaked into cols or root");
  assert.ok(synCount > 1000 && rootCount > 500 && polyCount > 0, "syns/root/poly buckets populated");

  // attribute & coincide w.col deduplication
  const attrNote = ctx.parseNote(byW.get("attribute"));
  assert.equal(attrNote.cols.length, 1);
  assert.match(attrNote.cols[0], /attribute A to B/);
  assert.match(attrNote.root, /tribute/);

  const coinNote = ctx.parseNote(byW.get("coincide"));
  assert.equal(coinNote.cols.length, 1, `coincide cols must dedup w.col and w.n: ${JSON.stringify(coinNote.cols)}`);
  assert.match(coinNote.cols[0], /coincide with/);
  assert.match(coinNote.root, /cide/);

  assert.deepEqual(dupPrefixWords, [], `Duplicate English collocation heads found:\n${dupPrefixWords.join("\n")}`);

  const autoNote = ctx.parseNote(byW.get("automatically"));
  assert.deepEqual(Array.from(autoNote.syns), ["voluntarily", "mechanically"]);
  assert.equal(autoNote.cols.length, 0);

  // Polysemy arrow parsing
  const syntheticPoly = { w: "sample", m: "v. 抽样", n: "核心义 -> 延伸义 · 记: sam + ple" };
  const pSyn = ctx.parseNote(syntheticPoly);
  assert.equal(pSyn.poly, "核心义 → 延伸义");
  assert.equal(pSyn.root, "sam + ple");
});

test("Wave 3: Automatically->automatically 迁移与高成熟度卡片 killWord()/markWordMastered() 绝不降级", () => {
  const now = Date.now();
  const env = createFakeDom({
    srs: JSON.stringify({
      Automatically: { iv: 12, s: 12.5, d: 4.2, e: 2.4, ease: 2.4, due: now + 10 * 86400000, r: 4, wCnt: 0, star: true, g: 2 },
      abandon: { iv: 90, s: 90, d: 2.8, e: 2.6, ease: 2.6, due: now + 90 * 86400000, r: 9, wCnt: 0, star: false, g: 2 },
      ability: { iv: 90, s: 90, d: 2.5, e: 2.7, ease: 2.7, due: now + 90 * 86400000, r: 10, wCnt: 0, star: true, g: 2 },
    }),
    notes: JSON.stringify({
      Automatically: "自动地，注意 -ically 拼写",
    }),
  });
  const { ctx, store } = env;

  // Automatically migrated in both S and NOTES
  assert.equal(ctx.S.Automatically, undefined);
  assert.equal(ctx.S.automatically.iv, 12);
  assert.equal(ctx.S.automatically.star, true);
  assert.equal(ctx.NOTES.Automatically, undefined);
  assert.equal(ctx.NOTES.automatically, "自动地，注意 -ically 拼写");
  assert.equal(JSON.parse(store.get("srs")).Automatically, undefined);
  assert.equal(JSON.parse(store.get("notes")).automatically, "自动地，注意 -ically 拼写");

  // Non-degrading killWord() on mature card (s=90, iv=90)
  ctx.setMode("card");
  ctx.initStudyQueue([vm.runInContext("WORDS[0]", ctx)]);
  ctx.killWord();
  assert.ok(ctx.S.abandon.s >= 90, `killWord degraded stability from 90 to ${ctx.S.abandon.s}`);
  assert.ok(ctx.S.abandon.iv >= 90, `killWord degraded iv from 90 to ${ctx.S.abandon.iv}`);
  assert.ok(ctx.S.abandon.d <= 2.8, `killWord worsened difficulty from 2.8 to ${ctx.S.abandon.d}`);

  // Non-degrading markWordMastered() on mature card (s=90, iv=90)
  ctx.markWordMastered("ability");
  assert.ok(ctx.S.ability.s >= 90, `markWordMastered degraded stability from 90 to ${ctx.S.ability.s}`);
  assert.ok(ctx.S.ability.iv >= 90, `markWordMastered degraded iv from 90 to ${ctx.S.ability.iv}`);
  assert.ok(ctx.S.ability.d <= 2.5, `markWordMastered worsened difficulty from 2.5 to ${ctx.S.ability.d}`);
  assert.equal(ctx.S.ability.star, true);
});

test("Wave 3: 4档 FSRS Study、listen 盲听模式、CFG 新字段白名单与 NOTES/TPROG 原子导入/回滚/重置", () => {
  const { ctx, elements, store } = createFakeDom();

  // 1) 4-grade FSRS Study (0/1/2/3)
  ctx.setMode("card");
  ctx.start(true);
  ctx.reveal();
  const studyHtml = elements.get("main").innerHTML;
  assert.match(studyHtml, /grade-bar g4/);
  assert.match(studyHtml, /g-easy/);
  assert.match(studyHtml, /grade\(0\)/);
  assert.match(studyHtml, /grade\(1\)/);
  assert.match(studyHtml, /grade\(2\)/);
  assert.match(studyHtml, /grade\(3\)/);

  // Grade 3 (Easy) on first new card -> iv === 7
  const firstW = vm.runInContext("Q[0].w", ctx);
  ctx.grade(3);
  assert.equal(ctx.S[firstW].iv, 7);

  // 2) listen blind mode hides headword before reveal, shows 4 grades after reveal
  ctx.switchStudyMode("listen");
  const listenFront = elements.get("main").innerHTML;
  assert.match(listenFront, /dict-wave-btn/);
  assert.doesNotMatch(listenFront, /class="w-main"/);
  ctx.reveal();
  const listenRev = elements.get("main").innerHTML;
  assert.match(listenRev, /class="w-main"/);
  assert.match(listenRev, /grade-bar g4/);

  // 3) CFG_WHITELIST includes audioRate, enFirst, immEx & validateImportPayload checks them
  const whitelist = vm.runInContext("CFG_WHITELIST", ctx);
  assert.equal(whitelist.has("audioRate"), true);
  assert.equal(whitelist.has("enFirst"), true);
  assert.equal(whitelist.has("immEx"), true);

  const valRes = ctx.validateImportPayload({
    srs: { abandon: { iv: 5, s: 5, d: 4.5, r: 2, wCnt: 0, star: true, g: 2, due: 1700000000000 } },
    cfg: { audioRate: 1.2, enFirst: true, immEx: false },
    notes: { abandon: "  个人助记内容  " },
    tprog: { "0": 2, "26": 1 },
  });
  assert.equal(valRes.ok, true);
  assert.equal(valRes.data.cfg.audioRate, 1.2);
  assert.equal(valRes.data.cfg.enFirst, true);
  assert.equal(valRes.data.cfg.immEx, false);
  assert.equal(valRes.data.notes.abandon, "个人助记内容");
  assert.deepEqual(JSON.parse(JSON.stringify(valRes.data.tprog)), { "0": 2, "26": 1 });

  // 4) Reject malformed / prototype-pollution notes & tprog payloads
  const badNoteTprogPayloads = [
    '{"srs":{},"notes":{"__proto__":"evil"}}',
    '{"srs":{},"notes":{"constructor":"evil"}}',
    JSON.stringify({ srs: {}, notes: { abandon: 12345 } }),
    JSON.stringify({ srs: {}, notes: { abandon: "x".repeat(501) } }),
    JSON.stringify({ srs: {}, notes: ["not-an-object"] }),
    '{"srs":{},"tprog":{"__proto__":2}}',
    JSON.stringify({ srs: {}, tprog: { badKey: 2 } }),
    JSON.stringify({ srs: {}, tprog: { "0": 5 } }),
    JSON.stringify({ srs: {}, tprog: { "0": -1 } }),
    JSON.stringify({ srs: {}, tprog: [1, 2] }),
  ];
  for (const bp of badNoteTprogPayloads) {
    assert.equal(ctx.importP(bp), false, `Must reject bad notes/tprog payload: ${bp.slice(0, 80)}`);
  }

  // 5) Atomic import rollback when notes or tprog storage write fails
  const fullPayload = JSON.stringify({
    srs: { ability: { iv: 15, s: 15, d: 4, due: 1700500000000, r: 4, wCnt: 0, star: false, g: 2 } },
    hist: { "Tue Nov 11 2026": 30 },
    cfg: { daily: 35, audioRate: 0.75, enFirst: true, immEx: false },
    notes: { ability: "new imported note" },
    tprog: { "1": 2, "26": 2 },
  });
  for (const failKey of ["notes", "tprog"]) {
    const rbEnv = createFakeDom({
      srs: JSON.stringify({ abandon: { iv: 4, s: 4, d: 5, due: 1700000000000, r: 2, wCnt: 0, star: false, g: 2 } }),
      notes: JSON.stringify({ abandon: "original note" }),
      tprog: JSON.stringify({ "0": 1 }),
    });
    rbEnv.setThrowOnSetKeys([failKey]);
    assert.equal(rbEnv.ctx.importP(fullPayload), true);
    assert.equal(rbEnv.ctx.confirmImportP(), false, `Must rollback when ${failKey} fails`);
    assert.equal(rbEnv.ctx.S.abandon.iv, 4);
    assert.equal(rbEnv.ctx.S.ability, undefined);
    assert.equal(rbEnv.ctx.NOTES.abandon, "original note");
    assert.equal(rbEnv.ctx.NOTES.ability, undefined);
    assert.equal(rbEnv.ctx.TPROG["0"], 1);
    assert.equal(rbEnv.ctx.TPROG["26"], undefined);
    assert.equal(JSON.parse(rbEnv.store.get("notes")).abandon, "original note");
    assert.equal(JSON.parse(rbEnv.store.get("tprog"))["0"], 1);
  }

  // 6) Successful atomic import commits NOTES & TPROG, and confirmReset() clears both
  assert.equal(ctx.importP(fullPayload), true);
  assert.equal(ctx.confirmImportP(), true);
  assert.equal(ctx.CFG.audioRate, 0.75);
  assert.equal(ctx.CFG.enFirst, true);
  assert.equal(ctx.CFG.immEx, false);
  assert.equal(ctx.NOTES.ability, "new imported note");
  assert.equal(ctx.TPROG["26"], 2);
  assert.equal(JSON.parse(store.get("notes")).ability, "new imported note");
  assert.equal(JSON.parse(store.get("tprog"))["26"], 2);

  ctx.confirmReset();
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.NOTES)), {});
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.TPROG)), {});
  assert.deepEqual(JSON.parse(store.get("notes") || "{}"), {});
  assert.deepEqual(JSON.parse(store.get("tprog") || "{}"), {});
});

test("Wave 3: 音频引擎优先级(Youdao->Baidu->离线TTS)、NotAllowedError 拦截与 Android Bridge 全链路", async () => {
  // 1) Web word audio priority: Youdao type=2 -> Baidu -> speechSynthesis
  const spokenWeb = [];
  class FakeUtterance {
    constructor(text) {
      this.text = text;
      this.lang = "";
      this.rate = 1;
    }
  }
  const fakeSpeech = {
    cancel() {},
    getVoices() { return [{ lang: "en-US", name: "US Voice" }]; },
    speak(u) { spokenWeb.push({ text: u.text, lang: u.lang, rate: u.rate }); },
  };
  const webEnv = createFakeDom({}, {
    speechSynthesis: fakeSpeech,
    SpeechSynthesisUtterance: FakeUtterance,
  });
  webEnv.ctx.setAudioRate(1.2);
  webEnv.ctx.play("abandon");
  assert.equal(webEnv.audioCreated.length, 1);
  assert.match(webEnv.audioCreated[0], /^https:\/\/dict\.youdao\.com\/dictvoice\?type=2&audio=abandon$/);
  assert.equal(webEnv.audioInstances[0].playbackRate, 1.2);

  // Trigger Youdao error -> falls back to Baidu TTS
  webEnv.audioInstances[0].onerror();
  assert.equal(webEnv.audioCreated.length, 2);
  assert.match(webEnv.audioCreated[1], /^https:\/\/fanyi\.baidu\.com\/gettts\?lan=en&text=abandon/);
  assert.equal(webEnv.audioInstances[1].playbackRate, 1.2);

  // Trigger Baidu error -> falls back to browser speechSynthesis
  webEnv.audioInstances[1].onerror();
  assert.equal(spokenWeb.length, 1);
  assert.equal(spokenWeb[0].text, "abandon");
  assert.equal(spokenWeb[0].lang, "en-US");
  assert.equal(spokenWeb[0].rate, 1.2);

  // Offline mode in Web -> skips network Audio(), goes straight to speechSynthesis
  webEnv.ctx.CFG.onlineAudio = false;
  webEnv.ctx.play("ability");
  assert.equal(webEnv.audioCreated.length, 2, "Offline mode must not create network Audio");
  assert.equal(spokenWeb.length, 2);
  assert.equal(spokenWeb[1].text, "ability");

  // 2) NotAllowedError guard: must NOT fall back to Baidu or offline TTS
  const spokenGuard = [];
  const guardEnv = createFakeDom({}, {
    speechSynthesis: {
      cancel() {},
      getVoices() { return []; },
      speak(u) { spokenGuard.push(u.text); },
    },
    SpeechSynthesisUtterance: FakeUtterance,
    onAudioPlay() {
      const err = new Error("Autoplay blocked");
      err.name = "NotAllowedError";
      return Promise.reject(err);
    },
  });
  guardEnv.ctx.play("abandon");
  await new Promise((r) => setImmediate(r));
  assert.equal(guardEnv.audioCreated.length, 1, "NotAllowedError must not trigger Baidu fallback");
  assert.equal(spokenGuard.length, 0, "NotAllowedError must not trigger offline TTS");

  // 3) AndroidAudio bridge: speakTts, setPlaybackRate, setSystemBarLightIcons, haptic, copyText, shareText
  const bridgeCalls = {
    speakTts: [],
    rates: [],
    sysBars: [],
    haptics: [],
    copied: [],
    shared: [],
  };
  const mockAndroid = {
    play: () => false,
    stop: () => {},
    setDark: () => {},
    setOnlineAudio: () => {},
    sentencePlay: () => false,
    cacheSentence: () => {},
    packCount: () => 0,
    packReady: () => false,
    downloadPack: () => {},
    downloadPackWithCount: () => {},
    packStatus: () => JSON.stringify({ state: "idle", percent: 0, unzip: 0, count: 0, ready: false, error: "" }),
    speakTts: (text, rate) => { bridgeCalls.speakTts.push([text, rate]); return true; },
    setPlaybackRate: (r) => { bridgeCalls.rates.push(r); },
    setSystemBarLightIcons: (s, n) => { bridgeCalls.sysBars.push([s, n]); },
    haptic: (k) => { bridgeCalls.haptics.push(k); },
    copyText: (t) => { bridgeCalls.copied.push(t); return true; },
    shareText: (title, text) => { bridgeCalls.shared.push([title, text]); },
  };
  const nativeEnv = createFakeDom({
    cfg: JSON.stringify({ onlineAudio: false, audioRate: 0.75, theme: "light", wall: "none" }),
  }, { AndroidAudio: mockAndroid });

  // Initial sync synced rate=0.75 and light system bar icons (false, false)
  assert.ok(bridgeCalls.rates.includes(0.75));
  assert.deepEqual(bridgeCalls.sysBars[bridgeCalls.sysBars.length - 1], [false, false]);

  // Offline play routes to AndroidAudio.speakTts without network Audio
  nativeEnv.ctx.play("abandon");
  assert.equal(nativeEnv.audioCreated.length, 0);
  assert.deepEqual(bridgeCalls.speakTts[0], ["abandon", 0.75]);

  // setAudioRate syncs to native
  nativeEnv.ctx.setAudioRate(1.2);
  assert.equal(bridgeCalls.rates[bridgeCalls.rates.length - 1], 1.2);

  // Dark wallpaper 'night' on light theme switches system bars to light icons (true, true); 'mint' switches back to (false, false)
  nativeEnv.ctx.setWall("night");
  assert.deepEqual(bridgeCalls.sysBars[bridgeCalls.sysBars.length - 1], [true, true]);
  nativeEnv.ctx.setWall("mint");
  assert.deepEqual(bridgeCalls.sysBars[bridgeCalls.sysBars.length - 1], [false, false]);
  nativeEnv.ctx.applyTheme("dark");
  assert.deepEqual(bridgeCalls.sysBars[bridgeCalls.sysBars.length - 1], [true, true]);

  // haptic triggered by reveal / grade / toggleStar
  nativeEnv.ctx.setMode("card");
  nativeEnv.ctx.start(true);
  nativeEnv.ctx.reveal();
  nativeEnv.ctx.grade(2);
  nativeEnv.ctx.toggleStar("abandon");
  assert.ok(bridgeCalls.haptics.includes("light"));
  assert.ok(bridgeCalls.haptics.includes("ok"));

  // copyText & shareReportNative prefer AndroidAudio bridge
  let copyOk = false;
  nativeEnv.ctx.copyText("hello cet6", () => { copyOk = true; }, () => {});
  assert.equal(copyOk, true);
  assert.equal(bridgeCalls.copied[0], "hello cet6");
  nativeEnv.ctx.shareReportNative();
  assert.equal(bridgeCalls.shared.length, 1);
  assert.match(bridgeCalls.shared[0][1], /我的六级600分备考打卡/);
});

test("Wave 3: TRANSLATION_DRILLS (30题+kw+#27 historical legends) 与 TPROG 持久化", () => {
  const { ctx, store } = createFakeDom();
  const drills = vm.runInContext("TRANSLATION_DRILLS", ctx);
  assert.equal(drills.length, 30);
  assert.match(drills[26].en, /historical legends/);
  assert.ok(drills[26].kw.includes("historical legends"));

  for (let i = 0; i < drills.length; i++) {
    const d = drills[i];
    assert.ok(Array.isArray(d.kw) && d.kw.length >= 3, `Drill #${i + 1} must have >=3 keywords`);
    const ev = ctx.evalTransDraft(d.en, d.kw);
    assert.equal(ev.pct, 100, `Drill #${i + 1} reference en must hit 100% of its own kw`);
  }

  // TPROG persistence across drillGrade(2) and drillGrade(1)
  ctx.go("trans");
  const idx0 = vm.runInContext("drillOrder[drillIdx % drillOrder.length]", ctx);
  ctx.drillGrade(2);
  assert.equal(ctx.TPROG[String(idx0)], 2);
  assert.equal(JSON.parse(store.get("tprog"))[String(idx0)], 2);

  const idx1 = vm.runInContext("drillOrder[drillIdx % drillOrder.length]", ctx);
  ctx.drillGrade(1);
  assert.equal(ctx.TPROG[String(idx1)], 1);
  assert.equal(JSON.parse(store.get("tprog"))[String(idx1)], 1);
});

test("Wave 3: MainActivity.kt 原生桥接与音频/系统栏静态契约检查", () => {
  const ktPath = path.resolve(__dirname, "../app/src/main/java/com/wcx/mywords/MainActivity.kt");
  const ktRaw = fs.readFileSync(ktPath, "utf8");
  const requiredTokens = [
    "AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK",
    "AUDIOFOCUS_LOSS_TRANSIENT",
    "TextToSpeech",
    "fun speakTts(",
    "fun setPlaybackRate(",
    "fun setSystemBarLightIcons(",
    "fun haptic(",
    "fun copyText(",
    "fun shareText(",
    'const val PACK_VERSION = "v3.8.2"',
  ];
  for (const tok of requiredTokens) {
    assert.ok(ktRaw.includes(tok), `MainActivity.kt missing required contract: ${tok}`);
  }
  assert.equal(
    [...ktRaw.matchAll(/[\u3000\u00a0\u2000-\u200f\u202f\u205f\ufeff]/g)].length,
    0,
    "MainActivity.kt must contain zero special Unicode spaces"
  );
});

