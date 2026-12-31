<div align="center">

# 📚 我的六级单词 · CET-6 Offline Mastery

**专为六级备考打造的纯粹离线背单词应用（目标分 425-710 自由调节）**

*真 FSRS-6 幂律遗忘算法 · 6081 词例句全带中译 · Android 内置 6081 条真人美音 · 网页与 Android 共用学习界面和词库*

<p>
  <a href="https://github.com/wcx1208/cet6-words/stargazers">
    <img src="https://img.shields.io/github/stars/wcx1208/cet6-words?style=for-the-badge&logo=github&color=f59e0b" alt="GitHub Stars"/>
  </a>
  <a href="https://github.com/wcx1208/cet6-words/releases/latest">
    <img src="https://img.shields.io/github/v/release/wcx1208/cet6-words?style=for-the-badge&color=2f5af0" alt="Latest Release"/>
  </a>
  <a href="https://github.com/wcx1208/cet6-words/releases">
    <img src="https://img.shields.io/github/downloads/wcx1208/cet6-words/total?style=for-the-badge&color=10b981" alt="Total Downloads"/>
  </a>
  <img src="https://img.shields.io/badge/词库-6081_词_(100%25例句含译)-ea580c?style=for-the-badge" alt="6081 Words"/>
  <img src="https://img.shields.io/badge/调度-FSRS--6_(21参数)-7c3aed?style=for-the-badge" alt="FSRS-6"/>
  <img src="https://img.shields.io/badge/Android-8.0%2B_%7C_PWA-0ea5e9?style=for-the-badge" alt="Android and Web"/>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-22c55e?style=for-the-badge" alt="MIT License"/>
  </a>
</p>

**[🌐 网页版秒开体验](https://wcx1208.github.io/cet6-words/) · [📲 下载最新正式签名 APK](https://github.com/wcx1208/cet6-words/releases/latest) · [📸 界面画廊](#-界面预览深浅双态--液态玻璃) · [🔬 算法与架构](#-双端同源工程架构) · [📋 更新日志](CHANGELOG.md)**

</div>

---

## 📸 界面预览（深浅双态 · 液态玻璃）

> 全部截图基于真实界面渲染 · 支持浅色护眼玻璃 / 午夜深空深色 / 6 套内置渐变壁纸 / 自定义相册背景（深浅双态 WCAG AA 高对比适配）

<div align="center">

<table>
  <tr>
    <td align="center" width="25%">
      <img src="docs/screenshots/home-light.png" width="190" alt="浅色今日舞台"/><br/>
      <sub><b>今日主舞台（浅色壁纸）</b><br/>双环完成度 · 记忆调度面板</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/home-dark.png" width="190" alt="午夜深色主题"/><br/>
      <sub><b>午夜墨蓝（深色模式）</b><br/>暗光夜读 · 高对比护眼</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/study.png" width="190" alt="沉浸式学习卡"/><br/>
      <sub><b>沉浸式学词舞台</b><br/>例句语境挖空 · FSRS 实时预估</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/detail.png" width="190" alt="词卡详情与辨析"/><br/>
      <sub><b>全维词卡解析与辨析</b><br/>词性彩色胶囊 · 词根 · 易混对比</sub>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/screenshots/stats.png" width="205" alt="自定义目标分战力诊断与FSRS曲线"/><br/>
      <sub><b>目标分战力诊断 &amp; FSRS-6 曲线</b><br/>425-710 自由调节 · 90% 留存曲线 · 12 周热力图</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/trans.png" width="205" alt="六级翻译特训"/><br/>
      <sub><b>六级汉译英专题特训</b><br/>6 大高频话题 · 30 句对照自评与朗读</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/list.png" width="205" alt="6081词虚拟列表与A-Z索引"/><br/>
      <sub><b>6081 词 A–Z 极速检索</b><br/>82px 虚拟滚动零卡顿 · 考频 / 易错筛选</sub>
    </td>
  </tr>
</table>

</div>

---

## ✨ 为什么还要再做一个背单词工具？

市面上的商业背词应用，往往把精力花在**开屏广告、强制社交打卡、每日弹窗买会员、以及把你的学习记录锁死在云端账号里**。

这个开源项目起初是作者日常备考顺手打磨的自用工具，后来整理开源分享出来，**希望不管你的当前起点和目标分数是多少（比如以 425 过线、500 稳过、550 高分或 600 冲刺为例），都能打开就用、用得舒服**。因此每一行代码只服务三件事：**零打扰打开就背、数学上最科学的复习节奏、上考场直接用得出的输出能力**。

| 对比维度 | 商业背单词 App（常见痛点） | 本项目 `cet6-words` |
| :--- | :--- | :--- |
| **广告与账号** | 开屏广告、弹窗会员、必须手机号登录 | **0 广告 · 0 登录 · 0 跟踪上报**，开源代码透明可查 |
| **离线可用性** | 断网就加载转圈、离线词库音频常付费解锁 | 网页缓存学习界面和词库，断网发音依赖本地英语音色。Android 内置 6081 条单词美音，例句包另行下载 |
| **复习算法** | 自创不透明伪间隔或老旧 SM-2 固定倍数 | **纯正 FSRS-6**（21 参数幂律遗忘曲线），按 `S` 与 `D` 精准踩点 90% 留存线 |
| **考场实战度** | 只给孤立中释与机器短句，背完仍不会做题 | **例句语境挖空预热 + 全句中译 + 30 句翻译特训 + 26 条高分写作句型** |
| **数据主权** | 换工具进度清零、不提供结构化完整导出 | **本机 `localStorage` 完全掌控** + 损坏缓存自动转存抢救 + 原子事务回滚 JSON 备份 |
| **工程体量** | 动辄几百 MB 安装包与重型前端框架 | 网页界面、词库、清单与图标均来自本站，无外部 CDN 依赖 |

---

## 🚀 核心功能全景

| 模块 | 硬核能力 |
| :--- | :--- |
| 🧠 **FSRS-6 记忆调度** | 完整实现 [FSRS-6](https://github.com/open-spaced-repetition/py-fsrs)（21 个默认权重参数）：为每个单词独立计算稳定性 `S`、难度 `D` 与可提取性 `R(t)`，动态瞄准 **90% 保持率**安排复习；修复模糊档位自锁、保证同态 `Easy > Good` 与 `180d` 平滑上限保护，完全兼容旧版 SM-2 迁移。 |
| 📚 **6081 词四阶词库** | 精准分层：**核心 2228 / 基础 2208 / 拓展 1557 / 进阶 88**；全部词条拥有 **100% 精选例句与地道中文翻译**、**6081/6081 统一彩色词性胶囊**、英文释义、词根助记、规范化国际音标（IPA）、考场搭配与 23792 条零断链可点按发声的易混辨析。 |
| 🎴 **四题型 + 智能递进** | 支持 **卡片认词 / 释义选择 / 拼写默写 / 听音默写**；「智能递进」模式根据单卡 FSRS 阶段自动派发最合适题型——初见认词预热 → 巩固期四选一 → 熟词拼写强化；拼写报错带 **LCS 逐字母 Diff 高亮** + 跟打肌肉记忆强化。 |
| ✍️ **写译专项突破** | **翻译特训**：覆盖中国文化、科技发展、教育人才、经济生活、社会民生、历史名胜六大六级高频题材共 **30 句**中译英对照训练与累计自评统计；**写作句型库**：5 大段落结构共 **26 条高分模板** + **15 组高分词替换表**。 |
| 🔊 **双离线音频引擎** | Android 端直接播放内置 `assets/audio/us/` **6081 条 56kbps 真人美音 MP3（100% 一一对应 6081 词，零冗余音频）**；偏好页一键下载 **`6081/6081` 句全覆盖例句离线语音包**（`69.8 MB` 无压缩 ZIP，原子校验并写入 `.pack_ready` 版本标记）。 |
| 📊 **自定义目标分战力诊断** | 内置 `425 过线 / 500 稳过 / 550 高分 / 600 冲刺` 一键预设，并支持 **`425-710` 目标分与可选参考起点分自由调节**；动态里程碑轴实时联动 · 三阶段备考规划 · FSRS 遗忘曲线（含 90% 黄金线）· 近 12 周学习热力图 · 近 7 日柱状图 · **顽固错词 Top 10 一键靶向清零**。 |
| 🎨 **液态玻璃与个性定制** | 液态毛玻璃高光容器、内置 6 套渐变壁纸 + 手机相册选图（独立 `wall_img` 键多级压缩存储）、双透明度滑杆、深浅双态 WCAG AA 对比度调优、Web Audio API 零体积实时合成音效、177 条严格校订英文名言。 |
| 🛡️ **三重数据安全防护** | ① **损坏留存抢救**：解析异常或坏数值类型自动转存至 `*_corrupt_<时间戳>` 并保护原键防覆盖；② **配额满红条告警**：固定悬浮告警条自动避让顶栏与词表并支持一键导出；③ **原子事务导入**：深度校验全部字段与 `dstat`，替换前校验落盘 `backup_pre_import`，任一核心键失败即完整回滚磁盘与 `wall_img`。 |

---

## 🔬 双端同源工程架构

一套零外部依赖的纯静态前端驱动两个平台：**GitHub Pages 网页版直接托管 `docs/`**，Android 客户端通过极简 **原生 WebView + `AndroidAudio` JS Bridge** 加载同源产物，Gradle `syncWebDocs` 任务在构建期自动建目录并校验快照同步，仓库不再重复跟踪生成产物。

```mermaid
flowchart LR
    subgraph Source["唯一事实源 docs/"]
        HTML["index.html（学习界面）"]
        DATA["data.js（约 3.1 MB · 6081 词）"]
    end

    subgraph Web["GitHub Pages / PWA"]
        GHP["在线网页版（浏览器 localStorage）"]
    end

    subgraph Android["Android 客户端（Kotlin + WebView）"]
        SYNC["Gradle syncWebDocs（构建期自动同步）"]
        WV["WebView 容器 &amp; 返回键统一接管"]
        BR["AndroidAudio 原生桥接（CAS 锁 / 音频焦点 / 单线程池）"]
        US["APK 内置 6081 条真人美音 MP3（零冗余）"]
        PACK["一键例句离线包（6081/6081 句 ZIP 校验解压）"]
    end

    HTML --> GHP
    DATA --> GHP
    HTML --> SYNC
    DATA --> SYNC
    SYNC --> WV
    WV <--> BR
    BR --> US
    BR --> PACK
```

---

## 📲 下载与使用指南

### 方式一：下载安装 Android APK（推荐）

前往 **[GitHub Releases 最新版](https://github.com/wcx1208/cet6-words/releases/latest)** 下载正式签名安装包 **`mywords-v3.8.4.apk`**（Android 8.0+，约 47 MB，内含 6081 条离线美音 MP3 与 18 条修订例句补丁）。

> **签名与无损升级提示**：
> `v3.7` 起已启用正式发布签名（`CN=wcx1208`）。`v3.7` / `v3.8` / `v3.8.1` / `v3.8.2` / `v3.8.3` 用户直接下载 `mywords-v3.8.4.apk` **同签名覆盖安装**即可，学习进度与历史数据自动保留；若你当前使用的是 `v3.6.3` 或更早的调试签名版，请先在「偏好设置 → 导出进度到剪贴板」备份 JSON，卸载旧版后再安装新版导入恢复。

安装完成后如需在完全无网环境下点读例句，可在应用内 **偏好设置 → 语音包与发音隐私 → 下载整包**，后台拉取 **`v3.8.2` 全覆盖例句离线包**（6081/6081 句，`69.8 MB`），全部校验通过并写入 `.pack_ready` 后即可 100% 离线播放。

### 方式二：网页版与离线重开

首次联网打开[六级单词网页版](https://wcx1208.github.io/cet6-words/)，在「偏好 → 网页离线学习」确认显示「页面和词库已就绪，可断网重开」。支持安装的浏览器可以通过菜单添加到主屏幕。缓存就绪后，同一浏览器配置下关闭页面再断网打开，仍可使用 6081 词库、学习、复习和续学。

网页仅预存学习页面、词库、应用清单和两个图标。真人美音 MP3 和例句语音包属于 Android 版。网页断网朗读与听写需要系统提供浏览器可用的本地英语音色。学习记录仍在 localStorage 中，浏览器回收缓存后需要联网恢复资源。清除站点数据可能同时移除学习记录，请提前导出备份。

评分、斩词、撤销和随身听评分会先暂存本次操作。出现「重试保存」时请暂停操作，检查存储空间及权限。若提示暂存失败，请保持页面打开并原地重试。已写入日志的操作会在下次启动时自动补齐，恢复时不会再次计算复习间隔。请勿清除站点数据或在多个窗口同时评分。暂停队列可跨启动恢复，撤销历史和随身听播放位置只保留在当前页面。

出现「更新已就绪」时，结束或暂停本轮，关闭该应用的所有标签页和独立窗口后重新打开。下载、校验或写入失败时，原有完整缓存仍可使用。

也可把 `docs/index.html` 和 `docs/data.js` 保存在同一目录本地打开。该方式与 Android 的 file 协议入口均不注册 Service Worker。

---

## 🔒 隐私与数据主权说明

1. **本地存储零上报**：所有 FSRS-6 记忆曲线（`srs`）、每日学习统计（`hist`）、翻译自评统计（`dstat`）与偏好配置（`cfg`）完全保存在本机 `localStorage` 中，**无注册登录、无广告 SDK、无任何后台数据采集**。
2. **可选「严格纯离线模式」**：
   - Android 端词汇发音始终优先播放随包内置离线美音；安装例句语音包后，例句同样本地播放。
   - 在偏好设置页可随时切换 **「联网兜底发音」开关**：关闭后，原生层在入队与落盘前双重拦截一切有道（`dict.youdao.com`）与百度（`fanyi.baidu.com`）TTS 请求，真正实现零外发请求运行。
3. **Android 系统备份透明说明**：`AndroidManifest.xml` 默认保留 `allowBackup="true"`，可在系统换机助手或厂商云备份中迁移本机进度；如需在 Android 与网页版之间跨端转移进度，使用偏好页的 JSON 导入/导出即可。

---

## 🖨 配套打印资料与致谢来源

配合 APP 每日刷词使用的两份排版打印手册随项目离线分发（仓库外）：
**《六级核心词汇全程手册》**（三级分级精记 649 记忆单元 + 详解 300 / 速刷 500 同源词表）与 **《六级备考全程作战手册》**（三阶段冲刺任务 + 分题型攻略 + 打卡日历）。

| 开源项目 / 数据源 | 在本项目中的用途 | 原始许可 |
| :--- | :--- | :--- |
| [open-spaced-repetition/py-fsrs](https://github.com/open-spaced-repetition/py-fsrs) | FSRS-6 21 参数幂律记忆算法数学模型 | MIT |
| [kajweb/dict](https://github.com/kajweb/dict) | 六级核心词书词义、例句与词根记忆基础语料 | — |
| [skywind3000/ECDICT](https://github.com/skywind3000/ECDICT) | 英文释义、柯林斯星级、BNC 词频与考纲标签 | MIT |
| [Tatoeba](https://tatoeba.org) | 高频地道例句增补与语境对齐 | CC-BY |

---

## 🛠 开发者：测试与本地构建

网页使用 `docs/` 静态文件。清单、入口和 Service Worker 的相对路径均解析到项目目录，GitHub Pages 上为 `/cet6-words/`。Gradle 的 `syncWebDocs` 仍只复制 index.html 和 data.js。

修改网页、词库、清单、图标或工作线程后，运行以下命令。首条命令只更新 docs/sw.js 内的 SHA-256 摘要和版本。只读核验时从第二条开始。文本按 LF 计算，PNG 按原始字节计算。新缓存只有在全量校验及写入成功后才可激活，清理仅匹配本应用当前作用域下的旧版本。

```bash
node scripts/pwa.mjs
node scripts/pwa.mjs --check
node test/fsrs.test.mjs
node test/browser.e2e.mjs
```

Node 回归包含 41 组测试，覆盖评分日志逐键故障、重试、冷启动恢复、草稿与选项顺序恢复、慢听原生桥、18 条修正例句 MP3、Android 专属爱丽丝壁纸隔离校验，以及 `targetScore` / `baseScore` 默认值、边界裁剪、约束保护与老备份兼容校验。浏览器测试需本机 Playwright 与 Chrome，可用环境变量 PLAYWRIGHT_PATH 和 CHROME_PATH 指定模块目录和可执行文件。测试监听随机回环端口，使用临时浏览器上下文、合成学习记录和模拟语音，覆盖 360、390、430 像素宽度、四题型、目标分实时切换、跨天恢复、离线重开、失败升级及同源缓存隔离。无痕上下文无法实际安装到主屏幕。

```bash
# 从源码构建 Android APK（仓库未提交 gradlew wrapper，需本机 JDK 17、Android SDK 34 与 Gradle 8.7；
# 若根目录存在 keystore.properties 则按 release 配置签名，否则生成未签名 release 包）
gradle clean syncWebDocs assembleRelease
```

---

<div align="center">

**如果这个纯粹、无广告、为你省下无数时间的六级开源项目帮到了你，欢迎右上角点亮一颗 ⭐ Star！**

*祝每位备考者稳步达成自己的六级目标分，如愿上岸 🎯*

[MIT License](LICENSE) · 词库原始语料版权归各数据源所有，仅用于个人学习用途

</div>
