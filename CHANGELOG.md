# Changelog

本文件记录「我的六级单词」（`cet6-words`）从早期 Jetpack Compose 原生版到 WebView 两端同源架构的完整版本演进历史。

---

## [v3.8.4] - 2026-12-31（versionCode 33 · 目标分与参考起点自由调节版）

### 新增功能与体验优化
-**目标分与参考起点自由调节**：偏好设置页与统计诊断页新增 `425 过线`、`500 稳过`、`550 高分`、`600 冲刺` 快捷预设及自定义滑杆/数值输入，支持目标分 `425-710` 与参考起点 `200-650`（自动约束起点低于目标），顶栏计划、里程碑进度轴与备考建议实时联动，并全局清除写死的旧分数文案。
-**数据兼容与安全校验**：`CFG` 新增 `targetScore`（默认 `550`）与 `baseScore`（默认 `400`），同步接入 `normalizeScores()`、`sanitizeState()`、`CFG_WHITELIST` 与 `validateImportPayload()`；旧备份缺失字段自动兜底，非法或越界数值安全拦截。
-**构建与测试升级**：`app/build.gradle.kts` 升级至 `versionCode = 33` / `versionName = "3.8.4"`，例句离线基础包继续沿用 `v3.8.2`（`sentence-voice-pack.zip` + 内置 18 条修正补丁）；`node test/fsrs.test.mjs` 扩充至 **41/41** 通过，`node test/browser.e2e.mjs` **10/10** 通过（合计 51 组全绿）。

---

## [v3.8.3] - 2026-12-30（versionCode 32 · 崩溃可恢复幂等日志、离线 PWA、草稿续学与原生安全加固版）

### 崩溃可恢复幂等评分日志与存储安全（`dot/20261230-cet-polish`）
- **WAL 预写日志与幂等回放**：评分、斩词、撤销与随身听评分先写入 `cet6_study_log`（冻结日期、FSRS 时间戳、历史增量与队列位置）；发生中断或静默丢写时锁定界面并支持原地重试，下次启动逐键回放且绝不重复调度。
- **跨天续学与队列健壮性**：没有到期词时复习入口保留当前队列；暂停后跨天仍可续学，撤销按原日期与实际词库扣回记录；随身听提前练习不计入到期复习；旧队列恢复时跳过已移除词条并兼容大小写变化；存储单键写满时在内存保留位置并提示。
- **原子导入与重置**：导入前无法读取原记录或无法删除旧 `dstat` 时中止并回滚；`confirmReset()` 改用 `commitStorage()` 逐键回读校验与失败逆序回滚；保留未知旧词并规范词条大小写，同时拒绝未知备份协议版本、非法 `tier`/`mode` 与非整数 `dstat`，并兼容六级真实单词 `prototype`。

### 离线 PWA 与移动端学习体验
- **经过 SHA-256 校验的离线 PWA 壳**：新增 `docs/sw.js`、`docs/manifest.webmanifest`、`docs/icon-192.png`、`docs/icon-512.png` 与 `scripts/pwa.mjs`；全量校验通过后才激活新缓存，失败时保留完整旧版，清理严格限定本应用作用域；`file://` 与 Android 容器不注册 Service Worker。
- **移动端排版、无障碍与防误触**：窄屏进度条独占一行，增大撤销与语速按钮，选择题增加符号与读屏标签，长卡上滑不误触翻卡；切题或评分后旧手势与旧音频回调不再作用于新卡；新增横屏紧凑布局与 `data-mode` 状态样式。
- **离线语音与回放控制**：断网或关闭联网兜底时仅调用原生本地资源与系统本地英语音色，拦截被中断请求抢播；听写模式新增 `0.75× 慢听`（`F4`）与 `听例句`（`F3`）按钮及 `F2/F3/F4` 快捷键；输入法组合态与长按连发（`isComposing`/`repeat`）不再误触发提交或切词。
- **草稿续学与文件备份**：支持保存并恢复未提交拼写、提示层数、释义偷看状态、核对状态及选择题原选项顺序（含首词零进度草稿）；设置页与原生容器打通系统文件选择器（SAF）JSON 导入导出（上限 5 MB，无需存储权限）；首页新增「听写 5 词」快捷入口。

### Android 原生容器与 18 条修正例句补丁
- **WebView 与语音包安全加固**：禁用 `allowFileAccess`、`allowContentAccess` 与 `javaScriptCanOpenWindowsAutomatically`，限制 `shouldOverrideUrlLoading` 仅允许本应用入口；语音包下载强制 HTTPS、精确 `PACK_BYTES`/`PACK_HASH`（SHA-256）/`PACK_COUNT` 与条目正则校验，使用 `ATOMIC_MOVE` 原子落盘与 MP3 魔数校验。
- **播放与生命周期完善**：新增 `playSlow(word)` 0.75× 慢听桥、`watchPlayback(ticket)` 完成回调（驱动随身听精准切词）、自适应应用图标 `@mipmap/ic_app`（内嵌爱丽丝头像 `@mipmap/ic_launcher`）、`onPause()` 调用 `checkpointStudy()`；恢复最终幻想爱丽丝高清壁纸至 `app/src/main/assets/wallpaper_default.png`（仅 Android 端通过 `hasDefaultWallpaper()` 默认启用并提供「爱丽丝」预设，网页端与 `docs/` 保持零占用）；内嵌 `app/src/main/assets/sentence_patch/` 共 18 条修订例句音频（复用 `v3.8.2` 离线基础包，无需重下 70 MB）。
- **构建与测试体系**：`app/build.gradle.kts` 升级至 `versionCode = 32` / `versionName = "3.8.3"`，新增 `verifyWebDocs` 任务，`gradle.properties` 将 `MaxMetaspaceSize` 调至 `768m`；整合后 `node test/fsrs.test.mjs` 共 **40/40** 通过，新增 `test/browser.e2e.mjs`（Playwright + Chrome）**10/10** 通过。

---

## [v3.8.2] - 2026-12-28（versionCode 31 · 深度审查精修、全词库例句同步与仓库瘦身版）

### 前端、UI/UX 与存储安全精修（GPT-6.3 Astra 审查 + Helium 闭环）
- **词性胶囊全覆盖**：修复 `renderMeaning()` 跳过单字母词性导致的 4719/6081 词缺失胶囊问题，补齐 `pron`/`interj`/`int`/`pl`/`abbr`，全库 **6081/6081** 词均呈现统一彩色词性胶囊。
- **深浅双态 WCAG AA 对比度升级**：为 `html.dark` 新增 `.pos-v`/`.pos-n`/`.pos-adj`/`.pos-adv`/`.pos-default` 专属配色；加深浅色词性胶囊、标签与模糊档评分按钮渐变；清理重复 `.num` 规则并补充 `.detail-block` `overflow-wrap:anywhere`。
- **移动端安全区与告警避让**：修复 `body.has-save-fail` 固定告警条对顶部栏、吐司与词表底部的遮挡，优化 `390×844` 及 `360px` 小屏留白与间距；弹窗范围文案统一为 `1-500`。
- **边界容错与语音包体验**：修复 `sanitizeState()` 首项为非对象时漏存 `rawSnapshot` 的边界；`pickWall()` 补齐 `localStorage.getItem("wall_img")` 异常捕获；`packPollStart()` 与 `packstate` 监听补充 `done && ready===false` 刷新分支；非原生 Web 端隐藏空 `#pack-bar` 进度轨；`SENT_PACK_URL` 升级至 `v3.8.2`。
- **前序审查收尾**：巩固原子导入事务与 `wall_img` 失败回滚、`relearnSet` 会话持久化、跨模式撤销 `prevWord`、`dstat` 翻译统计导入导出与 18 条内嵌文案校订。

### Android 原生容器与构建升级
- **版本升级**：`app/build.gradle.kts` 升级至 `versionCode = 31` / `versionName = "3.8.2"`，与 `MainActivity.kt` 的 `PACK_VERSION = "v3.8.2"` 严格对齐。
- **音频焦点与生命周期加固**：`focusListener` 完整处理 `AUDIOFOCUS_LOSS` / `TRANSIENT` / `CAN_DUCK`（切主线程暂停并在永久失焦时释放焦点）；`MediaPlayer` 出错回调补充 `failed.reset()`；`onDestroy()` 清理 `fileCallback` 并安全卸载 WebView 防内存泄漏；`onBackPressed()` 补齐 API 34 说明与 `isDestroyed || isFinishing` 护栏。
- **迁移与离线包校验防重**：`buildMigrationScript()` 仅在实际迁移成功且未销毁时重载，消除旧版冷启动双载闪烁；`cacheSentenceAsync` 在 `rename` 提交前二次复核 `onlineAudioEnabled` 且仅在新增文件时递增计数；`writePackReady()` 校验落盘返回值；解压循环响应线程中断、拒绝空名/`.` 开头条目并用 `HashSet` 去重防止虚增进度；`packStatus()` 百分比 `coerceIn(0, 100)`。
- **干净克隆自动同步**：`syncWebDocs` 新增 `includeEmptyDirs = false` 与 `doFirst { destinationDir.mkdirs() }`，确保移除 `assets/web/` 跟踪后直接构建仍可自动创建目录并完整同步 `docs/index.html` 与 `docs/data.js`。

### 6081 词库终极精修与全覆盖例句离线语音包
- **词库深查与规范化**：落实剩余全部 70 条 P2 `ex` 建议（去多余空格与 5 条例句/译文润色）；修复 116 词内容与排版细节（`en` 过时/偏义修正、`exm` 中文 `--` 统一为 `——`、全角标点与度号规范化、`royal`/`possession`/`request`/`filter` 等误译或残缺修复）；批量将 1194 词音标中的西里尔同形字 `ә`/`є` 规范化为标准 IPA `ə`/`ɛ`。合计修改 **1282 个唯一词**（`data.js` 3,228,138 字节，LF SHA256 `F387C6A2DADFEA4E6BDF2B6CD80693E31906265C15C046860C36D1AB2A148173`）。
- **硬红线全绿验证**：`w` 键顺序、`buildClozeRegex`、`ensureQuizOpts` 均为 **6081/6081**；`cf` 引用 23792 条零断链/零自引/零重复；特殊 Unicode 空格命中为 **0**。
- **6081/6081 例句语音包重建**：补录全部 55 条新变键例句（上一轮 30 句 + 本轮 25 句）百度 TTS MP3 零失败，逐个校验有效帧头（`ID3` 或 `0xFF 0xE0`）且体积 `>= 3500` 字节；无压缩（`ZIP_STORED`）打包 `sentence-voice-pack.zip` 共 **6081 条零多余零缺失**，体积 **73,203,082 字节**（`69.8 MB`），SHA256 `5CF24EA656C78034AEFE3936A5BA2415BEF7E97FB6C9196BD88792CC8D07AAD8`。

### 仓库瘦身与安全治理（释放约 8.58 MB 跟踪体积）
- **移除冗余与过时文件**：删除零引用的 `docs/wallpaper_default.png`（5.12 MB，原仅供旧版 Compose 主题使用）、过期 `docs/metadata.json`（仍记载 6194 词）、已冻结的 `legacy-compose/`（5 文件，历史保留于 Git 提交记录）、过时草稿 `DESIGN.md`。
- **美音 MP3 精确 1:1 对齐**：清除 `app/src/main/assets/audio/us/` 中 9 个历史删词遗留孤儿 MP3（`attent`/`despatch`/`equipe`/`gramme`/`misled`/`protend`/`seminate`/`shrank`/`vitamine`，66,764 字节），剩余精确 **6081 个 MP3** 与 6081 词 100% 一一对应。
- **消除重复产物与本机路径外泄**：将重复的构建期生成目录 `app/src/main/assets/web/` 与含本机绝对路径的 `.agents/`、`.claude/` 移出 Git 跟踪并加入 `.gitignore`（保留本地工作区符号链接与构建同步不受影响）。
- **测试套件强化**：`test/fsrs.test.mjs` 扩充至 **14/14** 全部通过。

---

## [v3.8.1] - 2026-11-23（versionCode 30 · 深度代码与词库审查精修版）

### 核心修复（P0 / P1）
- **FSRS-6「模糊（Hard）」间隔自锁修复**：将 `hardIv` 上限计算中的 `Math.round((s.iv || 1) * 1.25)` 修正为 `Math.max(2, Math.min(Math.max(1, rawIv), Math.ceil((s.iv || 1) * 1.25)))`，彻底解决 `iv === 1` 时连续选「模糊」导致复习间隔永久卡死在 1 天、难度 D 被单向推高至上限的记忆调度缺陷；同时保障 Easy 间隔严格高于同态 Good（封顶 180 天）。
- **自定义相册壁纸持久化闭环**：统一由 `localStorage.wall_img` 判定自定义壁纸状态，清理 `pickWall()` 失败回退分支向 `CFG.wallImg` 写回大图 Base64 的遗留问题，迁移失败时保留原 `CFG.wallImg`，并在设置页提供「清除自定义壁纸」按钮。
- **Gradle 双文件增量同步**：移除 `app/build.gradle.kts` 中 `syncWebDocs` 任务仅比对 `index.html` 修改时间的脆弱 `onlyIf` 护栏，交由 Gradle `Copy` 任务原生比对 `docs/index.html` 与 `docs/data.js` 内容快照，确保单独更新词库时 APK 构建必定同步。
- **本地存储防丢与损坏抢救体系**：
  - `safeLoad()` 解析异常时先将原始损坏字符串转存至 `*_corrupt_<timestamp>` 备份键，仅确认备份写入成功后才移除源键；若写入失败则保留源键与既有历史备份并暂停覆盖，防止二次丢数据。有效 JSON 中的坏数值类型（如字符串 `s:"30"`）也会留存副本并安全清洗，避免学习页 `toFixed` 崩溃。
  - 所有 `localStorage` 写入操作（`save` / `saveSrsOnly` / `saveHistOnly` / `saveCfgOnly`）均检查落盘返回值，配额溢出或写入失败时在顶部以 `position:fixed` 常驻红色告警条并支持一键导出备份。
- **安全原子导入与深度校验（`importP`）**：导入 JSON 前对全部词条的 `iv/s/d/due/r/wCnt` 数值合法性、`hist`、`dstat`（翻译统计）及 `cfg` 白名单键做深度校验；校验未通过前绝不污染内存状态；确认覆盖时先落盘校验 `backup_pre_import`，再写候选键，任一核心键写入失败即回滚全部磁盘键且不修改内存状态或清理会话。
- **Android 离线缓存、例句包校验与开关同步修复**：修复 `MainActivity.kt` 的 `cacheSentenceAsync()` 中 `setRequestProperty` 时序；新增 `setOnlineAudio` 同步拦截已排队的后台联网缓存；例句语音包改为临时文件校验通过后原子替换，仅在完整解压校验通过并写入 `.pack_ready` 版本标记后才报告就绪（`ready:true`），`error` 状态进度条严格归零。

### 词库、题库与隐私透明（P2）
- **发音隐私透明与纯离线开关**：在偏好设置页新增「联网兜底发音」开关与隐私/Android 系统备份（`allowBackup`）说明，支持一键切换为严格纯离线发音模式。
- **内嵌题库与名言库全面清洗**：
  - 修复 `QUOTES` 中因早期破折号切分导致的 7 处断句错位（后半句误作署名）、拼写与语法瑕疵、缺失句号及重复条目，精炼为 177 条高品质英文励志与治学名言。
  - 精修 `TRANSLATION_DRILLS`（30 句六级高频翻译）、`WRITING_BANK`（5 大类 26 条写作句型及语法批注）与 `UPGRADE_WORDS`（15 组高分替换词与真题搭配示例）。
- **6081 词库（`data.js`）深度审计与修复**：保持 6081 词与离线美音 100% 映射、例句挖空 `buildClozeRegex` 100% 匹配，补齐并修正英文释义 `en`、中文词性 `m`、例句 `ex`/`exm` 排版与截断问题、音标 `i` 及易混词 `cf` 关联；在基线已改写 278 句的基础上，本轮审查又精修 30 条缺陷/错配例句（与旧 278 句重叠 3 条；相对本地旧 `sentence-voice-pack.zip` 6078 键合计缺 305 键，相对散装 `work/audio_sents/` 仅缺本轮 30 句），离线整包须按最新词库重制并校验 `.pack_ready` 后方可全覆盖。
- **新增自动化单元测试**：新增 `test/fsrs.test.mjs`，覆盖 FSRS-6 连续 Hard/Again/Good/Easy 曲线、间隔饱和、旧版迁移、`safeLoad` 损坏保留、`saveFailed` 告警与 `importP` 安全拦截。

---

## [v3.8] - 2026-11-22（versionCode 29）

### 词库与内容
- 全量词库质量清查：修复例句首尾截断碎片、中英释义词性错配、英文释义 150 字符硬截断、词典元句子及重复共享例句问题。
- 音标覆盖率提升至 99.6%+，易混词 `cf` 与考场高频搭配全面校准。

### 视觉与交互升级
- 主题系统升级为「暖纸面护眼浅色」与「午夜墨蓝深色」双调色板，优化词性彩色胶囊（`v.` / `n.` / `adj.` / `adv.`）视觉层级。
- 拼写与听写模式新增逐字母 LCS Diff 高亮对比（标出正确、多打与漏打字母）。
- 新增基于 Web Audio API 离线实时合成的轻快交互音效（翻卡、答对、失误、连击、完成组），零额外音频体积。
- 统计诊断页新增 345→600 分里程碑进度轴、FSRS-6 遗忘曲线横纵坐标刻度与 12 周热力图强度图例。
- 性能收敛：`render()` 合并为单遍扫描，`saveCfgOnly()` 独立保存偏好，只读词卡弹窗关闭时跳过全页重绘。

---

## [v3.6 ~ v3.6.3] - 2026-11-21 ~ 2026-11-22

- **v3.6.3**：完成架构评审 23 项优化——自定义壁纸独立拆存 `localStorage.wall_img`、滑杆调参防抖省流、局部 DOM 更新、Fisher-Yates 均匀洗牌、语音包下载轮询收敛、Android 返回键统一由 `handleAndroidBack()` 接管，并在 `app/build.gradle.kts` 加入 `preBuild` 自动同步任务。
- **v3.6.1 / v3.6.2**：修复离线例句包 `packCount` 刷新、满包状态进度条显示、翻译特训轮内计数提示，以及 18 类词性识别与英文释义错位清零；移除已废弃的 `JS_BRIDGE` 注入脚本。
- **v3.6**：依据外部验收报告修复 P0/P1 交互缺陷，完成全词库二次清洗（剔除 9 条无效噪音词条，确立 6081 核心词库体系）。

---

## [v3.5] - 2026-11-21

- 备考目标升级为「六级 600 分」，默认目标考期适配至 2027 年 6 月，支持任意自定义考试日期与每日 1–500 词计划量。
- 词卡详情新增 ECDICT 英文释义（`en`）展示。
- 新增「翻译特训」模块（覆盖中国文化、科技与发展、教育与人才、经济与生活、社会与民生、历史与名胜六大话题共 30 句中译英自评训练）。
- 新增「写作句型库」模块（5 大类段落功能句型 + 15 组高分词替换表）。

---

## [v3.4] - 2026-11-21

- 全库数据升级与离线语音重制：内置 6090 条美式真人发音 MP3。
- 新增**例句离线语音包**（约 68MB，托管于 GitHub Releases `v3.4/sentence-voice-pack.zip`），支持在 Android 客户端偏好设置页一键后台下载解压、断点状态轮询与纯离线例句朗读。

---

## [v3.3] - 2026-11-20

- **Liquid Glass 液态玻璃视觉重构**：全面采用高光描边、多层毛玻璃通透卡片、动态流光进度条、底部灵动岛悬浮导航与统一内联线性 SVG 图标集。
- 新增「智能递进模式」（`smart`）：按单词当前 FSRS 记忆阶段自动分配卡片认词、四选一或拼写默写题型。
- 新增真题语境挖空预热（`makeCloze` / `buildClozeRegex`）、1 分钟 5 词微习惯快刷、15 词课间轻学与真题搭配特训入口。

---

## [v3.2] - 2026-11-11（versionCode 21）

- 移植标准 **FSRS-6**（21 参数幂律遗忘曲线）间隔重复调度算法，每个单词独立维护记忆稳定性 `S`、难度 `D` 与可提取性 `R(t)`，兼容并自动迁移旧版 SM-2 进度数据。
- 重构首页、词库虚拟滚动列表（82px 固定行高 + A-Z 快速索引）、生词错词本与统计诊断页信息层级。

---

## [v3.0 ~ v3.1] - 2026-11-10

- **v3.1**：补齐全部例句 100% 中文翻译（`exm`）；句子朗读改为优先本地缓存 + 在线 TTS 兜底，解决部分机型系统 `TextToSpeech` 引擎缺失导致的闪退。
- **v3.0（两端同源架构确立）**：Android 客户端由早期纯 Compose 界面切换为原生 WebView 容器 + `AndroidAudio` JavascriptInterface 原生音频桥接，实现 Android APP 与 GitHub Pages 网页版（`docs/`）100% 同源共享同一套前端代码与内置真人美音。

---

## [v2.8 ~ v2.9] - 2026-11-08 ~ 2026-11-10

- 初代完整形态（Jetpack Compose 原生版 + 独立 Web 预览版）：支持四阶难度分组、四种基础学习模式、FSRS 算法雏形、6 套内置渐变壁纸与相册选图（曾归档至 `legacy-compose/` 目录，`v3.8.2` 起自工作树移除并永久保留于 Git 历史）。
