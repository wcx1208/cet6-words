package com.wcx.mywords

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowInsetsController
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebResourceRequest
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import kotlin.math.roundToInt

/**
 * 安卓外壳：内嵌与网页版完全同源的 index.html + data.js（assets/web），
 * 发音优先使用 APK 内置的 6081 条真人美音（assets/audio/us），
 * 找不到才退回在线有道/百度，最后用系统语音。全部离线可用。
 */
class MainActivity : Activity() {

    private lateinit var web: WebView
    private var player: MediaPlayer? = null

    /** 小写词 -> 实际音频文件名（去扩展名），兼容首字母大写的文件 */
    private val audioMap = ConcurrentHashMap<String, String>(8192)
    private val audioIndexed = AtomicBoolean(false)
    private val audioIndexLatch = CountDownLatch(1)

    /** 后台池分离：bg 负责音频索引与单句缓存；packExecutor 独占整包下载，防止慢请求饿死语音包下载 */
    private val bg = Executors.newSingleThreadExecutor()
    private val packExecutor = Executors.newSingleThreadExecutor()

    /** 语速倍率（0.75 ~ 1.5），供前端磨耳朵与跟读模式调节 */
    @Volatile private var audioRate = 1.0f

    private val speechAttrs: AudioAttributes by lazy {
        AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()
    }

    /** 短暂压低背景音乐的语音焦点：播放单词/例句时不中断用户正在听的音乐，播完自动归还焦点 */
    private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
        if (change == AudioManager.AUDIOFOCUS_LOSS ||
            change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT
        ) {
            runOnUiThread {
                runCatching { if (player?.isPlaying == true) player?.pause() }
                abandonAudioFocus()
            }
        }
    }
    private var focusReq: AudioFocusRequest? = null

    /** 旧版进度迁移脚本，只在首次启动执行一次 */
    private var migrateScript: String? = null

    /** 网页 <input type=file> 的回调（选壁纸） */
    private var fileCallback: ValueCallback<Array<Uri>>? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // 音频索引移到后台线程，并配合 CountDownLatch 消除冷启动早期播放竞态
        bg.execute { indexAudio() }

        val initialDark = resolveInitialDark()
        val initialBg = if (initialDark) BG_DARK else BG_LIGHT
        window.decorView.setBackgroundColor(initialBg)

        web = WebView(this)
        web.setBackgroundColor(initialBg)
        setContentView(web)
        applySystemBars(initialDark)

        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            // android_asset 仍可访问。禁用对其他文件与内容提供者的网页直读。
            allowFileAccess = false
            allowContentAccess = false
            javaScriptCanOpenWindowsAutomatically = false
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_DEFAULT
            useWideViewPort = true
            loadWithOverviewMode = false
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                isAlgorithmicDarkeningAllowed = false
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                // 页面自己处理深色主题，禁止 WebView 强制反色
                @Suppress("DEPRECATION")
                forceDark = WebSettings.FORCE_DARK_OFF
            }
        }
        web.addJavascriptInterface(Bridge(), "AndroidAudio")
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                request.url.toString() != WEB_ENTRY

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                if (url != WEB_ENTRY || isFinishing || isDestroyed) return
                // 首次启动：把旧版（≤v2.9 Compose 版）的学习进度搬进网页存储，仅在实际迁移成功时重载一次
                migrateScript?.let { js ->
                    migrateScript = null
                    web.evaluateJavascript(js) { res ->
                        if (!isDestroyed && !isFinishing && res != null && res.contains("migrated")) {
                            web.reload()
                        }
                    }
                }
            }

            override fun onRenderProcessGone(view: WebView?, detail: RenderProcessGoneDetail?): Boolean {
                // 渲染进程崩了不要让整个 App 退出，重启一次界面
                runCatching {
                    startActivity(Intent(this@MainActivity, MainActivity::class.java)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
                    finish()
                }
                return true
            }
        }
        // 相册选壁纸：网页里的 <input type="file"> 需要原生接管，否则点击无反应
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                callback: ValueCallback<Array<Uri>>?,
                params: FileChooserParams?
            ): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                return try {
                    val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "image/*"
                    }
                    startActivityForResult(Intent.createChooser(intent, "选择壁纸"), REQ_PICK_IMAGE)
                    true
                } catch (e: Exception) {
                    fileCallback = null
                    false
                }
            }
        }

        migrateScript = buildMigrationScript()
        web.loadUrl(WEB_ENTRY)
    }

    /** 冷启动前读取上次深色状态或系统夜间模式，避免 WebView 渲染前闪白屏 */
    private fun resolveInitialDark(): Boolean {
        val saved = runCatching {
            getSharedPreferences(PREFS_UI, MODE_PRIVATE).getString(KEY_DARK, null)
        }.getOrNull()
        if (saved == "dark") return true
        if (saved == "light") return false
        val nightMask = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        return nightMask == Configuration.UI_MODE_NIGHT_YES
    }

    /**
     * 把 v2.9 及更早（Compose 版）保存在 SharedPreferences 里的进度转成网页版的 srs/hist。
     * 旧格式：{"v":2,"cards":{word:{st,sp,s,d,due,lr,r,l}},"hist":{"2026-10-5":37}}
     * 新格式：srs{word:{iv,e,due,r,wCnt,star,g}}、hist{"Mon Nov 09 2026":37}
     * 任何异常一律放弃迁移，绝不影响启动。
     */
    private fun buildMigrationScript(): String? = runCatching {
        val prefs = getSharedPreferences("progress", MODE_PRIVATE)
        val text = prefs.getString("data", null) ?: return null
        val root = JSONObject(text)
        val srs = JSONObject()
        val cards = if (root.optInt("v", 1) == 2) root.optJSONObject("cards")
        else {
            // v1: {"word":[iv, ease, due, reps, grade]}
            val legacy = JSONObject()
            root.keys().forEach { k ->
                root.optJSONArray(k)?.let { a ->
                    legacy.put(k, JSONObject()
                        .put("s", maxOf(a.optInt(0), 1)).put("d", a.optDouble(1, 2.5))
                        .put("due", a.optLong(2)).put("r", a.optInt(3)).put("l", 0))
                }
            }
            legacy
        } ?: return null
        if (cards.length() == 0) return null

        cards.keys().forEach { w ->
            val c = cards.optJSONObject(w) ?: return@forEach
            val s = c.optDouble("s", 0.0)
            val d = c.optDouble("d", 5.0)
            if (c.optInt("r", 0) <= 0 && s <= 0.0) return@forEach
            // FSRS 稳定性 -> 网页版的间隔天数
            val iv = s.roundToInt().coerceIn(1, 180)
            // 难度 1~10 -> 熟练度系数 3.0~1.3
            val e = (3.0 - (d.coerceIn(1.0, 10.0) - 1.0) / 9.0 * 1.7).coerceIn(1.3, 3.0)
            val lapses = c.optInt("l", 0)
            srs.put(w, JSONObject()
                .put("iv", iv)
                .put("e", Math.round(e * 100) / 100.0)
                .put("ease", Math.round(e * 100) / 100.0)
                .put("due", c.optLong("due", System.currentTimeMillis()))
                .put("r", c.optInt("r", 1))
                .put("wCnt", lapses)
                .put("star", false)
                .put("g", if (lapses > 0) 0 else 2))
        }
        if (srs.length() == 0) return null

        val hist = JSONObject()
        val oldHist = root.optJSONObject("hist")
        val fmt = java.text.SimpleDateFormat("EEE MMM dd yyyy", Locale.US)
        oldHist?.keys()?.forEach { k ->
            val n = oldHist.optLong(k, 0)
            if (n <= 0) return@forEach
            // 2026-10-5 -> Mon Oct 05 2026
            val p = k.split("-")
            if (p.size != 3) return@forEach
            runCatching {
                val cal = java.util.Calendar.getInstance()
                cal.set(p[0].toInt(), p[1].toInt() - 1, p[2].toInt(), 0, 0, 0)
                cal.set(java.util.Calendar.MILLISECOND, 0)
                hist.put(fmt.format(cal.time), n)
            }
        }

        """
(function(){
  try{
    if(localStorage.getItem('srs')) return 'skip';
    // 最后提交 srs，写入中断后下次可重试，保留已有网页打卡记录。
    if(localStorage.getItem('hist')===null)localStorage.setItem('hist', JSON.stringify(${hist}));
    localStorage.setItem('srs', JSON.stringify(${srs}));
    return 'migrated';
  }catch(e){ return 'err'; }
})();
"""
    }.getOrNull()


    /** 与生成端一致：小写，非字母数字连续串压成单个下划线 */
    private fun audioKey(word: String): String =
        word.trim().lowercase(Locale.US)
            .replace(RE_NON_ALNUM, "_")
            .trim('_')

    /** 建立词 -> 音频文件索引（一次性约几十毫秒） */
    private fun indexAudio() {
        try {
            assets.list("audio/us")?.forEach { fn ->
                val base = fn.substringBeforeLast('.')
                audioMap[audioKey(base)] = base
            }
        } catch (_: Exception) {
        } finally {
            audioIndexed.set(true)
            audioIndexLatch.countDown()
        }
    }

    /** 词 -> 实际音频文件名（去扩展名），等待冷启动索引并支持直接 openFd 兜底 */
    private fun resolveAsset(word: String): String? {
        val key = audioKey(word)
        if (key.isEmpty()) return null
        if (!audioIndexed.get()) {
            runCatching { audioIndexLatch.await(1500L, TimeUnit.MILLISECONDS) }
        }
        audioMap[key]?.let { return it }
        val candidates = LinkedHashSet<String>().apply {
            add(key)
            val trimmed = word.trim()
            if (trimmed.isNotEmpty()) if (audioKey(trimmed) == trimmed.lowercase(Locale.US)) add(trimmed)
            add(key.replaceFirstChar { it.uppercase(Locale.US) })
        }
        for (cand in candidates) {
            val found = runCatching {
                assets.openFd("audio/us/$cand.mp3").use { true }
            }.getOrDefault(false)
            if (found) {
                audioMap[key] = cand
                return cand
            }
        }
        return null
    }

    /** 安全原子替换：同目录 renameTo 直接覆盖旧文件；失败时通过临时备份回滚，绝不先删目标文件 */
    private fun atomicReplace(tmp: File, target: File): Boolean {
        if (tmp.renameTo(target)) return true
        return runCatching {
            val bak = File(target.parentFile, "${target.name}.${System.nanoTime()}.bak")
            val movedOld = target.exists() && target.renameTo(bak)
            if (tmp.renameTo(target)) {
                if (movedOld) runCatching { bak.delete() }
                true
            } else {
                if (movedOld) runCatching { bak.renameTo(target) }
                false
            }
        }.getOrDefault(false)
    }

    // ==================== 例句离线音频 ====================

    private fun sentDir(): File = File(filesDir, "sent_audio").apply { if (!exists()) mkdirs() }

    /** 与生成端 tts_gen.py 的 canon() 完全一致，保证 md5 键一致 */
    private fun canonText(t: String): String {
        var x = t.trim()
        x = x.replace(RE_SENT_EDGE, "")
        x = x.replace(RE_SENT_WS, " ")
        x = x.replace(RE_SENT_MULTI, " ").trim()
        return x
    }

    private fun sentKey(text: String): String {
        val d = MessageDigest.getInstance("MD5").digest(canonText(text).toByteArray(Charsets.UTF_8))
        return d.joinToString("") { "%02x".format(it) }.substring(0, 16)
    }

    private fun sentFile(text: String): File = File(sentDir(), sentKey(text) + ".mp3")

    /** 复用同一个 MediaPlayer（reset 后重载），避免频繁切词时反复创建/销毁 */
    private var completionTicket = 0
    private fun playbackFinished() {
        val ticket = completionTicket
        completionTicket = 0
        abandonAudioFocus()
        if (ticket > 0 && !isFinishing && !isDestroyed) {
            web.evaluateJavascript("window.cetPlaybackEnded && window.cetPlaybackEnded($ticket)", null)
        }
    }

    private fun ensurePlayer(): MediaPlayer {
        completionTicket = 0
        val p = player ?: MediaPlayer().also { mp ->
            mp.setAudioAttributes(speechAttrs)
            // 复用实例：播放完释放音频焦点；出错时复位脱离 Error 状态，下次直接重载
            mp.setOnCompletionListener { playbackFinished() }
            mp.setOnErrorListener { failed, _, _ ->
                playbackFinished()
                runCatching { failed.reset() }
                true
            }
            player = mp
        }
        return p
    }

    private fun applyPlaybackRate(p: MediaPlayer) {
        val rate = audioRate.coerceIn(0.75f, 1.5f)
        if (rate != 1.0f) {
            runCatching { p.playbackParams = p.playbackParams.setSpeed(rate) }
        }
    }

    private fun releasePlayer() {
        completionTicket = 0
        runCatching { player?.release() }
        player = null
        abandonAudioFocus()
    }

    private fun requestAudioFocus(): Boolean {
        val am = getSystemService(AUDIO_SERVICE) as AudioManager
        val req = focusReq ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
            .setAudioAttributes(speechAttrs)
            .setWillPauseWhenDucked(false)
            .setOnAudioFocusChangeListener(focusListener)
            .build().also { focusReq = it }
        return am.requestAudioFocus(req) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    }

    private fun abandonAudioFocus() {
        focusReq?.let {
            runCatching { (getSystemService(AUDIO_SERVICE) as AudioManager).abandonAudioFocusRequest(it) }
        }
    }

    private fun playLocalFile(f: File) {
        try {
            val p = ensurePlayer()
            p.reset()
            p.setAudioAttributes(speechAttrs)
            p.setDataSource(f.absolutePath)
            p.prepare()
            if (!requestAudioFocus()) return
            applyPlaybackRate(p)
            p.start()
        } catch (e: Exception) {
            releasePlayer()
        }
    }

    private fun baiduTtsUrl(text: String, spd: Int): String =
        "https://fanyi.baidu.com/gettts?lan=en&text=" +
            java.net.URLEncoder.encode(text, "UTF-8") + "&spd=$spd&source=web&per=0"

    /** 联网兜底发音开关（与前端 CFG.onlineAudio 同步，拦截已排队的后台缓存请求） */
    @Volatile private var onlineAudioEnabled = true

    /** 在同一目录原子替换，保留旧文件直至新文件就绪。 */
    private fun publishFile(tmp: File, target: File) {
        try {
            Files.move(tmp.toPath(), target.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        } catch (_: java.nio.file.AtomicMoveNotSupportedException) {
            check(atomicReplace(tmp, target))
        }
    }

    private fun validAudio(file: File): Boolean {
        if (!file.isFile || file.length() !in 3500L..MAX_AUDIO_BYTES) return false
        return file.inputStream().use {
            val first = it.read()
            val second = it.read()
            (first == 0xff && second >= 0xe0) || (first == 73 && second == 68 && it.read() == 51)
        }
    }

    private fun cacheSentenceAsync(text: String) {
        if (!onlineAudioEnabled || bg.isShutdown || text.length !in 1..2048) return
        bg.execute {
            if (!onlineAudioEnabled) return@execute
            var tmp: File? = null
            var conn: HttpURLConnection? = null
            try {
                val f = sentFile(text)
                if (validAudio(f)) return@execute
                // 唯一临时名，避免连续点击同一句时双线程写同一 .tmp
                val localTmp = File(sentDir(), f.name + "." + System.nanoTime() + ".tmp")
                tmp = localTmp
                conn = URL(baiduTtsUrl(canonText(text), 4)).openConnection() as HttpURLConnection
                conn.connectTimeout = 15000; conn.readTimeout = 30000
                conn.setRequestProperty("User-Agent", "Mozilla/5.0")
                if (!onlineAudioEnabled) { runCatching { localTmp.delete() }; tmp = null; return@execute }
                if (conn.responseCode !in 200..299) throw IllegalStateException("HTTP ${conn.responseCode}")
                conn.inputStream.use { inp ->
                    FileOutputStream(localTmp).use { out ->
                        val buffer = ByteArray(8192)
                        var size = 0L
                        while (true) {
                            val n = inp.read(buffer)
                            if (n < 0) break
                            size += n
                            check(onlineAudioEnabled && !Thread.currentThread().isInterrupted && size <= MAX_AUDIO_BYTES)
                            out.write(buffer, 0, n)
                        }
                    }
                }
                check(validAudio(localTmp) && onlineAudioEnabled)
                synchronized(countLock) {
                    val existed = f.exists()
                    publishFile(localTmp, f)
                    tmp = null
                    if (!existed && packCountN.get() >= 0) packCountN.incrementAndGet()
                }
            } catch (e: Exception) {
                runCatching { tmp?.delete() }
            } finally {
                runCatching { conn?.disconnect() }
            }
        }
    }

    // ---------- 语音包下载状态 ----------
    @Volatile private var packState = "idle"   // idle / downloading / done / error
    @Volatile private var packDone = 0L
    @Volatile private var packTotal = -1L
    @Volatile private var packUnzip = 0
    @Volatile private var packError = ""

    /** -1 = 尚未从磁盘初始化；AtomicInteger 保证并发缓存句子时计数不丢 */
    private val packCountN = AtomicInteger(-1)

    /** 下载进行中标志：CAS 抢占，快速连点不会起第二个下载任务 */
    private val packDownloading = AtomicBoolean(false)

    /** packCount() 磁盘重扫的互斥锁 */
    private val countLock = Any()

    // 仅完整离线构建附带此标记。轻量包仍沿用原下载和缓存路径。
    private val sentencePatch by lazy { assets.list("sentence_patch")?.toSet().orEmpty() }
    private val bundledSentences by lazy {
        runCatching {
            assets.open("sentences/pack.sha256").bufferedReader().use { it.readLine() == PACK_HASH }
        }.getOrDefault(false)
    }

    private fun packReadyFile(): File = File(sentDir(), ".pack_ready")

    private fun isPackReady(expectedTotal: Int = 0): Boolean = runCatching {
        if (bundledSentences) return@runCatching true
        val rf = packReadyFile()
        if (!rf.exists()) return@runCatching false
        val obj = JSONObject(rf.readText(Charsets.UTF_8))
        if (obj.optString("version", "") != PACK_VERSION) return@runCatching false
        val cnt = obj.optInt("count", 0)
        val exp = if (expectedTotal > 0) expectedTotal else obj.optInt("expected", 0)
        cnt == PACK_COUNT && exp == PACK_COUNT && packCount() >= cnt
    }.getOrDefault(false)

    private fun writePackReady(count: Int, expected: Int): Boolean = runCatching {
        val rf = packReadyFile()
        val tmp = File(sentDir(), ".pack_ready.${System.nanoTime()}.tmp")
        val json = JSONObject()
            .put("version", PACK_VERSION)
            .put("count", count)
            .put("expected", expected)
            .put("updatedAt", System.currentTimeMillis())
            .toString()
        tmp.writeText(json, Charsets.UTF_8)
        publishFile(tmp, rf)
        rf.exists() && rf.length() > 0
    }.getOrDefault(false)

    private fun packCount(): Int {
        if (bundledSentences) return PACK_COUNT
        val cached = packCountN.get()
        if (cached >= 0) return cached
        synchronized(countLock) {
            val again = packCountN.get()
            if (again >= 0) return again
            val n = sentDir().listFiles()?.count { it.name.endsWith(".mp3") } ?: 0
            packCountN.set(n)
            return n
        }
    }

    private fun setPackState(v: String) {
        packState = v
        runOnUiThread {
            if (isDestroyed || isFinishing) return@runOnUiThread
            runCatching { web.evaluateJavascript("document.dispatchEvent(new CustomEvent('packstate'))", null) }
        }
    }

    private fun downloadPackAsync(url: String, expectedTotal: Int = 0) {
        if (bundledSentences || url != PACK_URL || (expectedTotal != 0 && expectedTotal != PACK_COUNT) || packExecutor.isShutdown) return
        // 先 CAS 抢占再置状态：旧写法「先查后置」有 TOCTOU，连点两下会起两个线程写坏同一个 zip
        if (!packDownloading.compareAndSet(false, true)) return
        packDone = 0; packTotal = -1; packUnzip = 0; packError = ""
        setPackState("downloading")
        // 使用独立 packExecutor，避免被慢速单句缓存请求阻塞
        packExecutor.execute {
            val tmpZip = File(cacheDir, "sent_pack_${System.nanoTime()}.zip")
            var conn: HttpURLConnection? = null
            try {
                conn = URL(url).openConnection() as HttpURLConnection
                conn.connectTimeout = 20000; conn.readTimeout = 60000
                conn.instanceFollowRedirects = true
                conn.setRequestProperty("User-Agent", "Mozilla/5.0")
                val code = conn.responseCode
                if (code !in 200..299) {
                    packError = "服务器返回 $code，请稍后重试"
                    setPackState("error")
                    return@execute
                }
                check(conn.url.protocol == "https") { "下载连接无效" }
                packTotal = conn.contentLengthLong
                val sha = MessageDigest.getInstance("SHA-256")
                conn.inputStream.use { inp ->
                    FileOutputStream(tmpZip).use { out ->
                        val buf = ByteArray(64 * 1024)
                        while (true) {
                            if (Thread.currentThread().isInterrupted) throw InterruptedException("已取消")
                            val n = inp.read(buf)
                            if (n < 0) break
                            check(packDone + n <= PACK_BYTES) { "语音包大小异常" }
                            sha.update(buf, 0, n)
                            out.write(buf, 0, n); packDone += n
                        }
                    }
                }
                check(packDone == PACK_BYTES && sha.digest().joinToString("") { "%02x".format(it) } == PACK_HASH) {
                    "语音包校验失败，请重新下载"
                }
                val seenEntries = HashSet<String>(PACK_COUNT)
                ZipInputStream(tmpZip.inputStream().buffered()).use { zis ->
                    val dir = sentDir()
                    while (true) {
                        if (Thread.currentThread().isInterrupted) throw InterruptedException("已取消")
                        val e: ZipEntry = zis.nextEntry ?: break
                        val safeName = e.name
                        check(RE_PACK_ENTRY.matches(safeName) && seenEntries.add(safeName)) { "语音包目录异常" }
                        val outF = File(dir, safeName)
                        val tmpF = File.createTempFile("sent-", ".tmp", dir)
                        try {
                            FileOutputStream(tmpF).use { zis.copyTo(it) }
                            check(validAudio(tmpF)) { "例句音频无效" }
                            publishFile(tmpF, outF)
                            packUnzip++
                        } finally {
                            tmpF.delete()
                        }
                        zis.closeEntry()
                    }
                }
                tmpZip.delete()
                // 计数以磁盘为准：置 -1 触发重扫，避免覆盖掉包外单独缓存的句子数
                packCountN.set(-1)
                packCount()
                val minRequired = PACK_COUNT
                if (packUnzip == minRequired) {
                    if (writePackReady(packUnzip, minRequired)) {
                        packError = ""
                        setPackState("done")
                    } else {
                        packError = "写入校验标记失败，请检查存储空间"
                        setPackState("error")
                    }
                } else {
                    packError = if (packUnzip > 0) "语音包不完整：仅解压 $packUnzip / $minRequired 句" else "包内无有效音频文件"
                    setPackState("error")
                }
            } catch (e: Exception) {
                runCatching { tmpZip.delete() }
                packCountN.set(-1)
                packError = if (e is IllegalStateException) e.message ?: "语音包校验失败" else "下载中断，请检查网络与存储空间"
                setPackState("error")
            } finally {
                runCatching { conn?.disconnect() }
                packDownloading.set(false)
            }
        }
    }

    /** 必须在主线程调用：MediaPlayer 内部要建 Handler，需要 Looper */
    private fun startAsset(path: String, speed: Float = audioRate) {
        try {
            // use{}：setDataSource/prepare 抛异常时也会关闭 AssetFileDescriptor，不再泄漏
            assets.openFd(path).use { afd ->
                val p = ensurePlayer()
                p.reset()
                p.setAudioAttributes(speechAttrs)
                p.setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
                p.prepare()
                if (!requestAudioFocus()) return
                // 部分机型不支持变速，保留正常播放能力。
                runCatching { p.playbackParams = android.media.PlaybackParams().setSpeed(speed).setPitch(1f) }
                p.start()
            }
        } catch (e: Exception) {
            releasePlayer()
        }
    }

    /** 状态栏 / 导航栏跟随网页的明暗主题 */
    private fun applySystemBars(dark: Boolean) {
        val bar = if (dark) BG_DARK else BG_LIGHT
        window.statusBarColor = bar
        window.navigationBarColor = bar
        window.decorView.setBackgroundColor(bar)
        web.setBackgroundColor(bar)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
                    WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (dark) 0 else light, light)
        } else {
            @Suppress("DEPRECATION")
            var flags = window.decorView.systemUiVisibility
            @Suppress("DEPRECATION")
            flags = if (dark) flags and View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR.inv()
            else flags or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
            @Suppress("DEPRECATION")
            flags = if (dark) flags and View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR.inv()
            else flags or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = flags
        }
    }

    // 只经系统文档选择器读写用户指定的 JSON，不申请存储权限。
    private var pendingExport: String? = null
    private var choosingBackup = false

    private fun backupResult(message: String) {
        if (!isDestroyed && !isFinishing) web.evaluateJavascript("showToast(${JSONObject.quote(message)})", null)
    }

    private fun chooseBackup(payload: String?) {
        if (isDestroyed || isFinishing || choosingBackup) return
        if (payload != null && payload.toByteArray().size > BACKUP_LIMIT) {
            backupResult("备份超过 5 MB，请使用文本导出")
            return
        }
        val writing = payload != null
        val intent = Intent(if (writing) Intent.ACTION_CREATE_DOCUMENT else Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/json"
            if (writing) putExtra(Intent.EXTRA_TITLE, "cet6-${System.currentTimeMillis()}.json")
            else {
                type = "*/*"
                putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/json", "text/plain", "application/octet-stream"))
            }
        }
        pendingExport = payload
        choosingBackup = true
        try {
            startActivityForResult(intent, if (writing) REQ_EXPORT else REQ_IMPORT)
        } catch (_: Exception) {
            pendingExport = null
            choosingBackup = false
            backupResult("无法打开文件选择器，请使用文本备份")
        }
    }

    private fun transferBackup(uri: Uri, writing: Boolean, payload: String?) {
        bg.execute {
            runCatching {
                if (writing) {
                    val data = checkNotNull(payload)
                    checkNotNull(contentResolver.openOutputStream(uri, "wt")).use { it.write(data.toByteArray()) }
                    runOnUiThread { backupResult("备份文件已保存") }
                } else {
                    val data = checkNotNull(contentResolver.openInputStream(uri)).use { input ->
                        val out = java.io.ByteArrayOutputStream()
                        val buffer = ByteArray(16384)
                        while (true) {
                            val n = input.read(buffer)
                            if (n < 0) break
                            check(out.size() + n <= BACKUP_LIMIT)
                            out.write(buffer, 0, n)
                        }
                        out.toString("UTF-8")
                    }
                    val script = "if(window.page==='set')importP(${JSONObject.quote(data)})"
                    runOnUiThread { if (!isDestroyed && !isFinishing) web.evaluateJavascript(script, null) }
                }
            }.onFailure {
                runOnUiThread { backupResult("文件读写失败，请检查文件和空间。上限 5 MB") }
            }
        }
    }

    inner class Bridge {
        @JavascriptInterface
        fun exportBackup(payload: String) { runOnUiThread { chooseBackup(payload) } }

        @JavascriptInterface
        fun importBackup() { runOnUiThread { chooseBackup(null) } }

        @JavascriptInterface
        fun hasDefaultWallpaper(): Boolean = runCatching {
            assets.open("wallpaper_default.png").use { it.read() >= 0 }
        }.getOrDefault(false)

        /**
         * 注意：JavascriptInterface 的调用线程不是主线程，MediaPlayer 必须回主线程创建；
         * 这里只做「文件存在性」判断后异步播放，同步返回 true 让 JS 不再走在线兜底。
         */
        @JavascriptInterface
        fun play(word: String): Boolean = playWord(word, audioRate)

        @JavascriptInterface
        fun playSlow(word: String): Boolean = playWord(word, 0.75f)

        private fun playWord(word: String, speed: Float): Boolean {
            // 长文本（例句）不走 MediaPlayer：既没有对应音频，也能避开解码器异常
            if (word.length > 48) return false
            val actual = resolveAsset(word) ?: return false
            runOnUiThread { if (!isDestroyed && !isFinishing) runCatching { startAsset("audio/us/$actual.mp3", speed) } }
            return true
        }

        @JavascriptInterface
        fun watchPlayback(ticket: Int) {
            runOnUiThread {
                if (!isDestroyed && !isFinishing) {
                    completionTicket = ticket
                    if (!runCatching { player?.isPlaying == true }.getOrDefault(false)) playbackFinished()
                }
            }
        }

        @JavascriptInterface
        fun stop() {
            runOnUiThread { releasePlayer() }
        }

        @JavascriptInterface
        fun setRate(rate: Float) {
            audioRate = rate.coerceIn(0.75f, 1.5f)
        }

        @JavascriptInterface
        fun setDark(dark: Boolean) {
            runCatching {
                getSharedPreferences(PREFS_UI, MODE_PRIVATE)
                    .edit()
                    .putString(KEY_DARK, if (dark) "dark" else "light")
                    .apply()
            }
            runOnUiThread { applySystemBars(dark) }
        }

        /** 同步网页端「联网兜底发音」开关到原生，拦截已排队的缓存请求 */
        @JavascriptInterface
        fun setOnlineAudio(enabled: Boolean) {
            onlineAudioEnabled = enabled
        }

        /** 例句本地发音：有缓存返回 true 并直接播放 */
        @JavascriptInterface
        fun sentencePlay(text: String): Boolean {
            if (text.length !in 1..2048) return false
            val fileName = sentKey(text) + ".mp3"
            if (bundledSentences || fileName in sentencePatch) {
                val path = if (bundledSentences) "sentences/$fileName" else "sentence_patch/$fileName"
                // 名言、翻译等不一定在词表内，未命中时继续查找已有缓存。
                if (runCatching { assets.openFd(path).use { it.length > 0 } }.getOrDefault(false)) {
                    runOnUiThread { if (!isDestroyed && !isFinishing) startAsset(path) }
                    return true
                }
            }
            val f = sentFile(text)
            if (!runCatching { validAudio(f) }.getOrDefault(false)) return false
            runOnUiThread { if (!isDestroyed && !isFinishing) runCatching { playLocalFile(f) } }
            return true
        }

        /** 在线播放后顺手缓存，下次离线可用 */
        @JavascriptInterface
        fun cacheSentence(text: String) {
            if (!onlineAudioEnabled) return
            cacheSentenceAsync(text)
        }

        /** 已离线缓存的例句数量 */
        @JavascriptInterface
        fun packCount(): Int = this@MainActivity.packCount()

        /** 当前版本整包例句是否已通过完整校验 */
        @JavascriptInterface
        fun packReady(): Boolean = this@MainActivity.isPackReady()

        /** 一键下载整包例句发音（zip） */
        @JavascriptInterface
        fun downloadPack(url: String) {
            downloadPackAsync(url, 0)
        }

        /** 一键下载整包例句发音（带期望句数校验） */
        @JavascriptInterface
        fun downloadPackWithCount(url: String, expectedTotal: Int) {
            downloadPackAsync(url, expectedTotal)
        }

        /** 下载状态，供 JS 轮询：JSON（JSONObject 保证特殊字符安全转义） */
        @JavascriptInterface
        fun packStatus(): String {
            val percent = if (packState == "error") 0 else if (packTotal > 0) ((packDone * 100) / packTotal).toInt().coerceIn(0, 100) else -1
            return org.json.JSONObject()
                .put("bundled", bundledSentences)
                .put("state", packState)
                .put("percent", percent)
                .put("unzip", packUnzip)
                .put("count", this@MainActivity.packCount())
                .put("ready", this@MainActivity.isPackReady())
                .put("version", PACK_VERSION)
                .put("error", packError)
                .toString()
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQ_EXPORT || requestCode == REQ_IMPORT) {
            val payload = pendingExport
            pendingExport = null
            choosingBackup = false
            val uri = data?.data
            if (resultCode == RESULT_OK && uri?.scheme == "content") {
                if (requestCode == REQ_EXPORT && payload == null) backupResult("导出已中断，请重试")
                else transferBackup(uri, requestCode == REQ_EXPORT, payload)
            }
            return
        }
        if (requestCode == REQ_PICK_IMAGE) {
            val uri = if (resultCode == RESULT_OK) data?.data else null
            runCatching { fileCallback?.onReceiveValue(if (uri != null) arrayOf(uri) else null) }
            fileCallback = null
            return
        }
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        // Manifest 未启用 enableOnBackInvokedCallback，API 34 下此回调稳定有效；逻辑统一收敛至前端 handleAndroidBack()
        web.evaluateJavascript(
            "(function(){try{return (typeof window.handleAndroidBack==='function')?String(window.handleAndroidBack()):'exit';}catch(e){return 'exit';}})()"
        ) { result ->
            if (isDestroyed || isFinishing) return@evaluateJavascript
            if (result == null || !result.contains("nav")) finish()
        }
    }

    override fun onPause() {
        super.onPause()
        runCatching { if (player?.isPlaying == true) player?.pause() }
        abandonAudioFocus()
        web.evaluateJavascript("if(typeof checkpointStudy==='function') checkpointStudy()", null)
        web.onPause()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
    }

    override fun onDestroy() {
        bg.shutdownNow()
        packExecutor.shutdownNow()
        runCatching { fileCallback?.onReceiveValue(null) }
        fileCallback = null
        releasePlayer()
        runCatching {
            web.stopLoading()
            web.loadUrl("about:blank")
            web.removeJavascriptInterface("AndroidAudio")
            web.webChromeClient = null
            (web.parent as? android.view.ViewGroup)?.removeView(web)
            web.destroy()
        }
        super.onDestroy()
    }

    private companion object {
        const val REQ_PICK_IMAGE = 1001
        const val REQ_EXPORT = 1002
        const val REQ_IMPORT = 1003
        const val BACKUP_LIMIT = 5 * 1024 * 1024
        const val WEB_ENTRY = "file:///android_asset/web/index.html"
        const val PACK_VERSION = "v3.8.2"
        const val PREFS_UI = "ui_prefs"
        const val KEY_DARK = "theme_dark"
        const val PACK_URL = "https://github.com/wcx1208/cet6-words/releases/download/$PACK_VERSION/sentence-voice-pack.zip"
        const val PACK_HASH = "5cf24ea656c78034aefe3936a5ba2415bef7e97fb6c9196bd88792cc8d07aad8"
        const val PACK_COUNT = 6081
        const val PACK_BYTES = 73203082L
        const val MAX_AUDIO_BYTES = 2097152L
        val RE_PACK_ENTRY = Regex("[a-f0-9]{16}\\.mp3")

        val BG_LIGHT: Int = Color.rgb(0xF2, 0xF2, 0xF7)
        val BG_DARK: Int = Color.rgb(0x0A, 0x0B, 0x0F)

        // 正则只编译一次：此前 audioKey 每次播放重编译、canonText 每次缓存重编译
        val RE_NON_ALNUM = Regex("[^a-z0-9]+")
        val RE_SENT_EDGE = Regex("^[.\\u2026]+|[.\\u2026]+\u0024")
        val RE_SENT_WS = Regex("[\\u00a0\\u2000-\\u200b\\u3000]")
        val RE_SENT_MULTI = Regex("\\s{2,}")
    }
}
