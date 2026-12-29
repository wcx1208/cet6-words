package com.wcx.mywords

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.PlaybackParams
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Looper
import android.os.SystemClock
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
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
import java.util.concurrent.atomic.AtomicLong
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import kotlin.math.roundToInt

/**
 * 安卓外壳：内嵌与网页版完全同源的 index.html + data.js（assets/web），
 * 发音优先使用 APK 内置的 6081 条真人美音（assets/audio/us），
 * 例句优先播放离线缓存包，找不到才按开关走在线接口或内置系统 TextToSpeech。全部离线可用。
 */
class MainActivity : Activity() {

    private lateinit var web: WebView
    private var player: MediaPlayer? = null

    /** 小写词 -> 实际音频文件名（去扩展名），兼容文件名大小写差异 */
    private val audioMap = ConcurrentHashMap<String, String>(8192)
    private val audioIndexLatch = CountDownLatch(1)

    /** 单线程串行后台池：音频索引、例句缓存、语音包下载共用，替代裸 Thread */
    private val bg = Executors.newSingleThreadExecutor()

    /** 播放倍速（0.6f ~ 1.5f），与前端 CFG.audioRate 同步 */
    @Volatile private var playbackRate: Float = 1.0f

    /** 内置离线系统 TTS（en-US）：兜底离线例句 / 翻译特训 / 名言朗读 */
    private var tts: TextToSpeech? = null
    @Volatile private var ttsReady = false
    @Volatile private var ttsInitStarted = false
    @Volatile private var ttsFailed = false
    @Volatile private var pendingTtsText: String? = null
    @Volatile private var pendingTtsRate: Float = 1.0f
    private val ttsUtteranceSeq = AtomicLong(0)
    @Volatile private var activeTtsUtteranceId: String? = null

    /** 音频焦点（API 26+）：朗读时短暂压低背景音乐，失去焦点时自动暂停避免混音 */
    private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
        if (change == AudioManager.AUDIOFOCUS_LOSS ||
            change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT ||
            change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK
        ) {
            runOnUiThread {
                runCatching { if (player?.isPlaying == true) player?.pause() }
                if (change != AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
                    activeTtsUtteranceId = null
                    runCatching { tts?.stop() }
                }
                if (change == AudioManager.AUDIOFOCUS_LOSS) abandonAudioFocus()
            }
        }
    }
    private var focusReq: AudioFocusRequest? = null

    /** Edge-to-edge 安全区（CSS px）与系统栏状态 */
    @Volatile private var safeTopPx = 0
    @Volatile private var safeBottomPx = 0
    @Volatile private var pageLoaded = false
    private var currentLightStatusIcons = false
    private var currentLightNavIcons = false
    private var lastBackPressMs = 0L

    /** 旧版进度迁移脚本，只在首次启动执行一次 */
    private var migrateScript: String? = null

    /** 网页 <input type=file> 的回调（支持相册壁纸与 JSON 备份导入） */
    private var fileCallback: ValueCallback<Array<Uri>>? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // 音频索引移到后台线程：6081 个文件名的主线程扫描会拖慢冷启动
        bg.execute { indexAudio() }

        val initialDark = getInitialDark()
        setupEdgeToEdge()

        web = WebView(this).apply {
            overScrollMode = View.OVER_SCROLL_NEVER
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            setBackgroundColor(if (initialDark) BG_DARK else BG_LIGHT)
        }
        window.decorView.setBackgroundColor(if (initialDark) BG_DARK else BG_LIGHT)
        setContentView(web)

        attachSafeAreaListener()

        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = true
            allowContentAccess = true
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
            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                pageLoaded = true
                injectSafeAreaInsets()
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
        // 文件选择：同时支持壁纸图片（image/*）与学习进度备份（.json / application/json）
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                callback: ValueCallback<Array<Uri>>?,
                params: FileChooserParams?
            ): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                return try {
                    val accepts = params?.acceptTypes?.filter { it.isNotBlank() }.orEmpty()
                    val wantsJson = accepts.any {
                        val low = it.lowercase(Locale.US)
                        low.contains("json") || low == ".txt" || low.startsWith("text/")
                    }
                    val wantsImage = !wantsJson && (accepts.isEmpty() || accepts.any {
                        it.lowercase(Locale.US).startsWith("image/")
                    })
                    val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        if (wantsJson) {
                            type = "*/*"
                            putExtra(
                                Intent.EXTRA_MIME_TYPES,
                                arrayOf("application/json", "text/plain", "application/octet-stream")
                            )
                        } else if (wantsImage) {
                            type = "image/*"
                        } else {
                            type = "*/*"
                        }
                    }
                    val title = when {
                        wantsJson -> "选择备份文件"
                        wantsImage -> "选择壁纸"
                        else -> "选择文件"
                    }
                    startActivityForResult(Intent.createChooser(intent, title), REQ_PICK_FILE)
                    true
                } catch (e: Exception) {
                    fileCallback = null
                    false
                }
            }
        }

        migrateScript = buildMigrationScript()
        applySystemBars(initialDark, persist = false)
        web.loadUrl("file:///android_asset/web/index.html")
        // 延迟轻预热离线 TTS，避免拖慢冷启动首帧
        web.postDelayed({ ensureTtsInit() }, 1500L)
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
    localStorage.setItem('srs', JSON.stringify(${srs}));
    localStorage.setItem('hist', JSON.stringify(${hist}));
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

    /** 建立词 -> 音频文件索引（一次性约几十毫秒），完成后放行冷启动门闩 */
    private fun indexAudio() {
        try {
            runCatching {
                assets.list("audio/us")?.forEach { fn ->
                    val base = fn.substringBeforeLast('.')
                    audioMap[audioKey(base)] = base
                }
            }
        } finally {
            audioIndexLatch.countDown()
        }
    }

    /** 词 -> 实际音频文件名（去扩展名），找不到返回 null；冷启动尚未索引完时短等或直探 assets */
    private fun resolveAsset(word: String): String? {
        val key = audioKey(word)
        if (key.isEmpty()) return null
        audioMap[key]?.let { return it }
        if (audioIndexLatch.count > 0) {
            runCatching { audioIndexLatch.await(400, TimeUnit.MILLISECONDS) }
            audioMap[key]?.let { return it }
        }
        if (audioIndexLatch.count > 0) {
            val directHit = runCatching {
                assets.openFd("audio/us/$key.mp3").use { true }
            }.getOrDefault(false)
            if (directHit) {
                audioMap[key] = key
                return key
            }
        }
        return null
    }

    // ==================== 例句离线音频与系统 TTS ====================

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

    private fun clampRate(rate: Float): Float =
        if (rate.isNaN() || rate.isInfinite()) 1.0f else rate.coerceIn(0.6f, 1.5f)

    private fun buildAudioAttributes(): AudioAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()

    /** 通知前端音频播放自然结束或出错（供 .is-playing 状态清除与磨耳朵自动连播使用） */
    private fun dispatchAudioEvent(name: String) {
        runOnUiThread {
            if (isDestroyed || isFinishing) return@runOnUiThread
            runCatching {
                web.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('$name'))",
                    null
                )
            }
        }
    }

    /** 复用同一个 MediaPlayer（reset 后重载），避免频繁切词时反复创建/销毁 */
    private fun ensurePlayer(): MediaPlayer {
        val p = player ?: MediaPlayer().also { mp ->
            // 复用实例：播放完释放音频焦点并派发 audioended；出错时复位脱离 Error 状态并派发 audioerror
            mp.setAudioAttributes(buildAudioAttributes())
            mp.setOnCompletionListener {
                abandonAudioFocus()
                dispatchAudioEvent("audioended")
            }
            mp.setOnErrorListener { failed, _, _ ->
                abandonAudioFocus()
                runCatching { failed.reset() }
                dispatchAudioEvent("audioerror")
                true
            }
            player = mp
        }
        return p
    }

    /** 停止当前播放并复位复用 MediaPlayer（不销毁实例，也不触发 audioended） */
    private fun stopPlayback() {
        pendingTtsText = null
        activeTtsUtteranceId = null
        runCatching { tts?.stop() }
        player?.let { mp ->
            runCatching {
                if (mp.isPlaying) mp.stop()
                mp.reset()
            }.onFailure {
                releasePlayer()
            }
        }
        abandonAudioFocus()
    }

    /** 仅在 Activity 销毁或不可恢复异常时释放 MediaPlayer */
    private fun releasePlayer() {
        runCatching { player?.release() }
        player = null
        abandonAudioFocus()
    }

    private fun requestAudioFocus(): Boolean {
        val am = getSystemService(AUDIO_SERVICE) as AudioManager
        val req = focusReq ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
            .setAudioAttributes(buildAudioAttributes())
            .setOnAudioFocusChangeListener(focusListener)
            .build().also { focusReq = it }
        return am.requestAudioFocus(req) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    }

    private fun abandonAudioFocus() {
        focusReq?.let {
            runCatching { (getSystemService(AUDIO_SERVICE) as AudioManager).abandonAudioFocusRequest(it) }
        }
    }

    /** 启动已 prepare() 的 MediaPlayer，并按当前倍速配置 PlaybackParams */
    private fun startPreparedPlayer(p: MediaPlayer) {
        if (!requestAudioFocus()) {
            dispatchAudioEvent("audioerror")
            return
        }
        val rate = playbackRate
        runCatching {
            p.playbackParams = PlaybackParams().allowDefaults().setSpeed(rate)
        }
        if (!p.isPlaying) p.start()
    }

    private fun playLocalFile(f: File) {
        try {
            pendingTtsText = null
            activeTtsUtteranceId = null
            runCatching { tts?.stop() }
            val p = ensurePlayer()
            p.reset()
            p.setAudioAttributes(buildAudioAttributes())
            p.setDataSource(f.absolutePath)
            p.prepare()
            startPreparedPlayer(p)
        } catch (e: Exception) {
            releasePlayer()
            dispatchAudioEvent("audioerror")
        }
    }

    /** 懒初始化系统离线英文 TTS（主线程调用） */
    private fun ensureTtsInit() {
        if (ttsInitStarted || ttsFailed || isDestroyed || isFinishing) return
        ttsInitStarted = true
        var created: TextToSpeech? = null
        created = runCatching {
            TextToSpeech(applicationContext) { status ->
                runOnUiThread {
                    val engine = created ?: tts
                    if (isDestroyed || isFinishing) {
                        runCatching { engine?.stop(); engine?.shutdown() }
                        tts = null
                        ttsReady = false
                        return@runOnUiThread
                    }
                    if (status == TextToSpeech.SUCCESS && engine != null) {
                        val usRes = engine.setLanguage(Locale.US)
                        val langOk = usRes != TextToSpeech.LANG_MISSING_DATA &&
                            usRes != TextToSpeech.LANG_NOT_SUPPORTED
                        val finalOk = if (langOk) true else {
                            val enRes = engine.setLanguage(Locale.ENGLISH)
                            enRes != TextToSpeech.LANG_MISSING_DATA &&
                                enRes != TextToSpeech.LANG_NOT_SUPPORTED
                        }
                        if (finalOk) {
                            runCatching { engine.setAudioAttributes(buildAudioAttributes()) }
                            engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                                override fun onStart(utteranceId: String?) {}
                                override fun onDone(utteranceId: String?) {
                                    if (utteranceId != null && utteranceId == activeTtsUtteranceId) {
                                        activeTtsUtteranceId = null
                                        abandonAudioFocus()
                                        dispatchAudioEvent("audioended")
                                    }
                                }
                                @Deprecated("Deprecated in Java")
                                override fun onError(utteranceId: String?) {
                                    if (utteranceId != null && utteranceId == activeTtsUtteranceId) {
                                        activeTtsUtteranceId = null
                                        abandonAudioFocus()
                                        dispatchAudioEvent("audioerror")
                                    }
                                }
                                override fun onError(utteranceId: String?, errorCode: Int) {
                                    if (utteranceId != null && utteranceId == activeTtsUtteranceId) {
                                        activeTtsUtteranceId = null
                                        abandonAudioFocus()
                                        dispatchAudioEvent("audioerror")
                                    }
                                }
                            })
                            ttsReady = true
                            val queued = pendingTtsText
                            val queuedRate = pendingTtsRate
                            pendingTtsText = null
                            if (!queued.isNullOrBlank()) {
                                speakWithTtsEngine(queued, queuedRate)
                            }
                        } else {
                            ttsFailed = true
                            val hadPending = !pendingTtsText.isNullOrBlank()
                            pendingTtsText = null
                            runCatching { engine.shutdown() }
                            tts = null
                            if (hadPending) dispatchAudioEvent("audioerror")
                        }
                    } else {
                        ttsFailed = true
                        val hadPending = !pendingTtsText.isNullOrBlank()
                        pendingTtsText = null
                        runCatching { engine?.shutdown() }
                        tts = null
                        if (hadPending) dispatchAudioEvent("audioerror")
                    }
                }
            }
        }.getOrElse {
            ttsFailed = true
            val hadPending = !pendingTtsText.isNullOrBlank()
            pendingTtsText = null
            if (hadPending) dispatchAudioEvent("audioerror")
            null
        }
        tts = created
    }

    private fun speakWithTtsEngine(text: String, rate: Float) {
        val engine = tts ?: run {
            dispatchAudioEvent("audioerror")
            return
        }
        player?.let { mp ->
            runCatching {
                if (mp.isPlaying) mp.stop()
                mp.reset()
            }
        }
        if (!requestAudioFocus()) {
            dispatchAudioEvent("audioerror")
            return
        }
        val uid = "tts_${ttsUtteranceSeq.incrementAndGet()}"
        activeTtsUtteranceId = uid
        runCatching {
            engine.setSpeechRate(rate)
            val params = Bundle().apply {
                putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_MUSIC)
            }
            val code = engine.speak(text, TextToSpeech.QUEUE_FLUSH, params, uid)
            if (code != TextToSpeech.SUCCESS) {
                activeTtsUtteranceId = null
                abandonAudioFocus()
                dispatchAudioEvent("audioerror")
            }
        }.onFailure {
            activeTtsUtteranceId = null
            abandonAudioFocus()
            dispatchAudioEvent("audioerror")
        }
    }

    private fun shutdownTts() {
        pendingTtsText = null
        activeTtsUtteranceId = null
        ttsReady = false
        runCatching { tts?.stop(); tts?.shutdown() }
        tts = null
    }

    private fun baiduTtsUrl(text: String, spd: Int): String =
        "https://fanyi.baidu.com/gettts?lan=en&text=" +
            java.net.URLEncoder.encode(text, "UTF-8") + "&spd=$spd&source=web&per=0"

    /** 联网兜底发音开关（与前端 CFG.onlineAudio 同步，拦截已排队的后台缓存请求） */
    @Volatile private var onlineAudioEnabled = true

    /** 后台把一句的发音下载到本地缓存（下次离线可播） */
    private fun cacheSentenceAsync(text: String) {
        if (!onlineAudioEnabled) return
        bg.execute {
            if (!onlineAudioEnabled) return@execute
            var tmp: File? = null
            var conn: HttpURLConnection? = null
            try {
                val f = sentFile(text)
                if (f.exists() && f.length() > 3500) return@execute
                // 唯一临时名，避免连续点击同一句时双线程写同一 .tmp
                val localTmp = File(sentDir(), f.name + "." + System.nanoTime() + ".tmp")
                tmp = localTmp
                conn = URL(baiduTtsUrl(canonText(text), 4)).openConnection() as HttpURLConnection
                conn.connectTimeout = 15000; conn.readTimeout = 30000
                conn.setRequestProperty("User-Agent", "Mozilla/5.0")
                if (!onlineAudioEnabled) { runCatching { localTmp.delete() }; tmp = null; return@execute }
                if (conn.responseCode !in 200..299) throw IllegalStateException("HTTP ${conn.responseCode}")
                conn.inputStream.use { inp -> FileOutputStream(localTmp).use { out -> inp.copyTo(out) } }
                if (localTmp.length() > 3500 && onlineAudioEnabled) {
                    val existed = f.exists()
                    if (existed) f.delete()
                    if (localTmp.renameTo(f)) {
                        tmp = null
                        if (!existed && packCountN.get() >= 0) packCountN.incrementAndGet()   // 仅在新增文件 rename 成功后计数，避免替换坏文件重复累加
                    } else {
                        runCatching { localTmp.delete() }
                        tmp = null
                    }
                } else {
                    runCatching { localTmp.delete() }
                    tmp = null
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

    private fun packReadyFile(): File = File(sentDir(), ".pack_ready")

    private fun isPackReady(expectedTotal: Int = 0): Boolean = runCatching {
        val rf = packReadyFile()
        if (!rf.exists()) return@runCatching false
        val obj = JSONObject(rf.readText(Charsets.UTF_8))
        if (obj.optString("version", "") != PACK_VERSION) return@runCatching false
        val cnt = obj.optInt("count", 0)
        val exp = if (expectedTotal > 0) expectedTotal else obj.optInt("expected", 0)
        cnt > 0 && (exp <= 0 || cnt >= exp)
    }.getOrDefault(false)

    private fun writePackReady(count: Int, expected: Int): Boolean = runCatching {
        val rf = packReadyFile()
        val tmp = File(sentDir(), ".pack_ready.tmp")
        val json = JSONObject()
            .put("version", PACK_VERSION)
            .put("count", count)
            .put("expected", expected)
            .put("updatedAt", System.currentTimeMillis())
            .toString()
        tmp.writeText(json, Charsets.UTF_8)
        if (rf.exists()) rf.delete()
        if (!tmp.renameTo(rf)) { tmp.copyTo(rf, overwrite = true); tmp.delete() }
        rf.exists() && rf.length() > 0
    }.getOrDefault(false)

    private fun packCount(): Int {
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
        // 先 CAS 抢占再置状态：旧写法「先查后置」有 TOCTOU，连点两下会起两个线程写坏同一个 zip
        if (!packDownloading.compareAndSet(false, true)) return
        packDone = 0; packTotal = -1; packUnzip = 0; packError = ""
        setPackState("downloading")   // 先清零上一轮计数再置位通知前端，避免读取到残留进度
        bg.execute {
            val tmpZip = File(cacheDir, "sent_pack.zip")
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
                packTotal = conn.contentLengthLong
                conn.inputStream.use { inp ->
                    FileOutputStream(tmpZip).use { out ->
                        val buf = ByteArray(64 * 1024)
                        while (true) {
                            if (Thread.currentThread().isInterrupted) throw InterruptedException("已取消")
                            val n = inp.read(buf)
                            if (n < 0) break
                            out.write(buf, 0, n); packDone += n
                        }
                    }
                }
                val seenEntries = HashSet<String>(expectedTotal.coerceAtLeast(64))
                ZipInputStream(tmpZip.inputStream().buffered()).use { zis ->
                    val dir = sentDir()
                    while (true) {
                        if (Thread.currentThread().isInterrupted) throw InterruptedException("已取消")
                        val e: ZipEntry = zis.nextEntry ?: break
                        if (!e.isDirectory) {
                            val safeName = File(e.name).name
                            if (safeName.isNotBlank() && !safeName.startsWith(".") && safeName.endsWith(".mp3")) {
                                val outF = File(dir, safeName)
                                val tmpF = File(dir, "$safeName.${System.nanoTime()}.tmp")
                                try {
                                    FileOutputStream(tmpF).use { zis.copyTo(it) }
                                    if (tmpF.length() > 3500) {
                                        if (outF.exists()) outF.delete()
                                        if (tmpF.renameTo(outF)) {
                                            if (seenEntries.add(safeName)) packUnzip++
                                        } else {
                                            runCatching { tmpF.delete() }
                                        }
                                    } else {
                                        runCatching { tmpF.delete() }
                                    }
                                } catch (ex: Exception) {
                                    runCatching { tmpF.delete() }
                                    throw ex
                                }
                            }
                        }
                        zis.closeEntry()
                    }
                }
                tmpZip.delete()
                // 计数以磁盘为准：置 -1 触发重扫，避免覆盖掉包外单独缓存的句子数
                packCountN.set(-1)
                packCount()
                val minRequired = if (expectedTotal > 0) expectedTotal else 1
                if (packUnzip >= minRequired) {
                    if (writePackReady(packUnzip, expectedTotal)) {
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
                packError = e.message ?: "下载失败"
                setPackState("error")
            } finally {
                runCatching { conn?.disconnect() }
                packDownloading.set(false)
            }
        }
    }

    /** 必须在主线程调用：MediaPlayer 内部要建 Handler，需要 Looper */
    private fun startAsset(actual: String) {
        try {
            pendingTtsText = null
            activeTtsUtteranceId = null
            runCatching { tts?.stop() }
            // use{}：setDataSource/prepare 抛异常时也会关闭 AssetFileDescriptor，不再泄漏
            assets.openFd("audio/us/$actual.mp3").use { afd ->
                val p = ensurePlayer()
                p.reset()
                p.setAudioAttributes(buildAudioAttributes())
                p.setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
                p.prepare()
                startPreparedPlayer(p)
            }
        } catch (e: Exception) {
            releasePlayer()
            dispatchAudioEvent("audioerror")
        }
    }

    // ==================== Edge-to-Edge 与安全区桥接 ====================

    private fun getInitialDark(): Boolean = runCatching {
        val prefs = getSharedPreferences(PREFS_UI, MODE_PRIVATE)
        if (prefs.contains(KEY_LAST_DARK)) {
            prefs.getBoolean(KEY_LAST_DARK, false)
        } else {
            (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                Configuration.UI_MODE_NIGHT_YES
        }
    }.getOrDefault(false)

    private fun saveLastDark(dark: Boolean) {
        runCatching {
            getSharedPreferences(PREFS_UI, MODE_PRIVATE)
                .edit()
                .putBoolean(KEY_LAST_DARK, dark)
                .apply()
        }
    }

    private fun setupEdgeToEdge() {
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.TRANSPARENT
        @Suppress("DEPRECATION")
        window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isStatusBarContrastEnforced = false
            window.isNavigationBarContrastEnforced = false
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false)
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (
                window.decorView.systemUiVisibility or
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                    View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                )
        }
    }

    private fun attachSafeAreaListener() {
        web.setOnApplyWindowInsetsListener { v, insets ->
            val density = resources.displayMetrics.density.coerceAtLeast(1f)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val sys = insets.getInsets(
                    WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout()
                )
                val ime = insets.getInsets(WindowInsets.Type.ime())
                val imeOpen = ime.bottom > 0
                val targetPad = if (imeOpen) ime.bottom else 0
                if (v.paddingBottom != targetPad) v.setPadding(0, 0, 0, targetPad)
                safeTopPx = (sys.top / density).roundToInt().coerceAtLeast(0)
                safeBottomPx = if (imeOpen) 0 else (sys.bottom / density).roundToInt().coerceAtLeast(0)
                injectSafeAreaInsets()
                WindowInsets.CONSUMED
            } else {
                @Suppress("DEPRECATION")
                val sysTop = insets.systemWindowInsetTop
                @Suppress("DEPRECATION")
                val sysBottom = insets.systemWindowInsetBottom
                val cutoutTop = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    insets.displayCutout?.safeInsetTop ?: 0
                } else 0
                val cutoutBottom = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    insets.displayCutout?.safeInsetBottom ?: 0
                } else 0
                val imeThreshold = (120f * density).roundToInt()
                val imeOpen = sysBottom > imeThreshold
                val targetPad = if (imeOpen) sysBottom else 0
                if (v.paddingBottom != targetPad) v.setPadding(0, 0, 0, targetPad)
                safeTopPx = (maxOf(sysTop, cutoutTop) / density).roundToInt().coerceAtLeast(0)
                safeBottomPx = if (imeOpen) 0 else (maxOf(sysBottom, cutoutBottom) / density).roundToInt().coerceAtLeast(0)
                injectSafeAreaInsets()
                @Suppress("DEPRECATION")
                insets.consumeSystemWindowInsets()
            }
        }
        web.requestApplyInsets()
    }

    private fun injectSafeAreaInsets() {
        if (!pageLoaded || isDestroyed || isFinishing) return
        val t = safeTopPx
        val b = safeBottomPx
        val js = "(function(){try{var s=document.documentElement.style;s.setProperty('--sat','${t}px');s.setProperty('--sab','${b}px');}catch(e){}})()"
        runOnUiThread {
            if (!isDestroyed && !isFinishing) {
                runCatching { web.evaluateJavascript(js, null) }
            }
        }
    }

    /**
     * 控制状态栏 / 导航栏图标明暗：
     * lightStatus = true 表示使用浅色（白色）状态栏图标（适合深色主题或深色壁纸）；
     * lightStatus = false 表示使用深色图标（适合浅色主题或浅色壁纸）。
     */
    private fun applySystemBarIcons(lightStatus: Boolean, lightNav: Boolean) {
        currentLightStatusIcons = lightStatus
        currentLightNavIcons = lightNav
        val darkStatusIcons = !lightStatus
        val darkNavIcons = !lightNav
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
                WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            var appearance = 0
            if (darkStatusIcons) appearance = appearance or WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
            if (darkNavIcons) appearance = appearance or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(appearance, mask)
        } else {
            @Suppress("DEPRECATION")
            var flags = window.decorView.systemUiVisibility or
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            @Suppress("DEPRECATION")
            flags = if (darkStatusIcons) flags or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
            else flags and View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR.inv()
            @Suppress("DEPRECATION")
            flags = if (darkNavIcons) flags or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
            else flags and View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR.inv()
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = flags
        }
    }

    /** 状态栏 / 导航栏图标与底色跟随网页明暗主题（保持全透明 Edge-to-Edge） */
    private fun applySystemBars(dark: Boolean, persist: Boolean = true) {
        if (persist) saveLastDark(dark)
        val bg = if (dark) BG_DARK else BG_LIGHT
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.TRANSPARENT
        @Suppress("DEPRECATION")
        window.navigationBarColor = Color.TRANSPARENT
        web.setBackgroundColor(bg)
        window.decorView.setBackgroundColor(bg)
        applySystemBarIcons(lightStatus = dark, lightNav = dark)
    }

    inner class Bridge {
        /**
         * 注意：JavascriptInterface 的调用线程不是主线程，MediaPlayer 必须回主线程创建；
         * 这里只做「文件存在性」判断后异步播放，同步返回 true 让 JS 不再走在线兜底。
         */
        @JavascriptInterface
        fun play(word: String): Boolean {
            // 长文本（例句）不走 MediaPlayer：既没有对应音频，也能避开解码器异常
            if (word.length > 48) return false
            val actual = resolveAsset(word) ?: return false
            runOnUiThread { runCatching { startAsset(actual) } }
            return true
        }

        @JavascriptInterface
        fun stop() {
            runOnUiThread { stopPlayback() }
        }

        @JavascriptInterface
        fun setDark(dark: Boolean) {
            runOnUiThread { applySystemBars(dark) }
        }

        /** 独立控制状态栏 / 导航栏浅色图标（供深色壁纸或沉浸卡片按需覆盖） */
        @JavascriptInterface
        fun setSystemBarLightIcons(lightStatus: Boolean, lightNav: Boolean) {
            runOnUiThread { applySystemBarIcons(lightStatus, lightNav) }
        }

        /** 同步播放倍速（0.6f ~ 1.5f），对单词 MP3、例句 MP3 与离线系统 TTS 均生效 */
        @JavascriptInterface
        fun setPlaybackRate(rate: Float) {
            playbackRate = clampRate(rate)
        }

        /** 同步网页端「联网兜底发音」开关到原生，拦截已排队的缓存请求 */
        @JavascriptInterface
        fun setOnlineAudio(enabled: Boolean) {
            onlineAudioEnabled = enabled
        }

        /** 例句本地发音：有缓存返回 true 并直接播放 */
        @JavascriptInterface
        fun sentencePlay(text: String): Boolean {
            val f = sentFile(text)
            if (!f.exists() || f.length() < 3500) return false
            runOnUiThread { runCatching { playLocalFile(f) } }
            return true
        }

        /** 内置系统离线英文 TTS（en-US）：播完自动派发 window audioended 事件 */
        @JavascriptInterface
        fun speakTts(text: String, rate: Float): Boolean {
            val clean = text.trim()
            if (clean.isEmpty() || ttsFailed) return false
            val targetRate = if (rate > 0f && rate.isFinite()) clampRate(rate) else playbackRate
            runOnUiThread {
                if (isDestroyed || isFinishing) return@runOnUiThread
                if (ttsReady && tts != null) {
                    speakWithTtsEngine(clean, targetRate)
                } else {
                    pendingTtsText = clean
                    pendingTtsRate = targetRate
                    ensureTtsInit()
                }
            }
            return true
        }

        /** 单参重载，默认沿用当前 playbackRate */
        @JavascriptInterface
        fun speakTts(text: String): Boolean = speakTts(text, playbackRate)

        /** 零权限原生触觉反馈（遵循系统触感开关） */
        @JavascriptInterface
        fun haptic(kind: String) {
            val code = when (kind.lowercase(Locale.US)) {
                "ok", "confirm", "good", "easy" ->
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.CONFIRM
                    else HapticFeedbackConstants.VIRTUAL_KEY
                "bad", "reject", "error", "again" ->
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.REJECT
                    else HapticFeedbackConstants.LONG_PRESS
                "combo", "heavy", "done" -> HapticFeedbackConstants.CONTEXT_CLICK
                else -> HapticFeedbackConstants.CLOCK_TICK
            }
            runOnUiThread {
                if (!isDestroyed && !isFinishing) {
                    runCatching { web.performHapticFeedback(code) }
                }
            }
        }

        /** 原生剪贴板写入：解决 file:// WebView 中 navigator.clipboard 不可靠的问题 */
        @JavascriptInterface
        fun copyText(text: String): Boolean {
            if (Looper.myLooper() == Looper.getMainLooper()) {
                return runCatching {
                    val cm = getSystemService(CLIPBOARD_SERVICE) as ClipboardManager
                    cm.setPrimaryClip(ClipData.newPlainText("cet6-words", text))
                    true
                }.getOrDefault(false)
            }
            val result = AtomicBoolean(false)
            val latch = CountDownLatch(1)
            runOnUiThread {
                try {
                    if (!isDestroyed && !isFinishing) {
                        val cm = getSystemService(CLIPBOARD_SERVICE) as ClipboardManager
                        cm.setPrimaryClip(ClipData.newPlainText("cet6-words", text))
                        result.set(true)
                    }
                } catch (_: Exception) {
                    result.set(false)
                } finally {
                    latch.countDown()
                }
            }
            runCatching { latch.await(500, TimeUnit.MILLISECONDS) }
            return result.get()
        }

        /** 调起系统原生分享面板（用于打卡成绩单或备份文本分享） */
        @JavascriptInterface
        fun shareText(title: String, text: String) {
            if (text.isBlank()) return
            runOnUiThread {
                if (isDestroyed || isFinishing) return@runOnUiThread
                runCatching {
                    val subject = title.ifBlank { "我的六级单词" }
                    val intent = Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(Intent.EXTRA_SUBJECT, subject)
                        putExtra(Intent.EXTRA_TEXT, text)
                    }
                    startActivity(Intent.createChooser(intent, subject))
                }
            }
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

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            applySystemBarIcons(currentLightStatusIcons, currentLightNavIcons)
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        web.requestApplyInsets()
        applySystemBarIcons(currentLightStatusIcons, currentLightNavIcons)
        injectSafeAreaInsets()
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQ_PICK_FILE) {
            val uris = if (resultCode == RESULT_OK) {
                WebChromeClient.FileChooserParams.parseResult(resultCode, data)
                    ?: data?.data?.let { arrayOf(it) }
            } else null
            runCatching { fileCallback?.onReceiveValue(uris) }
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
            if (result == null || !result.contains("nav")) {
                val now = SystemClock.elapsedRealtime()
                if (now - lastBackPressMs < 2000L) {
                    finish()
                } else {
                    lastBackPressMs = now
                    Toast.makeText(this@MainActivity, "再按一次退出应用", Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    override fun onPause() {
        super.onPause()
        pendingTtsText = null
        activeTtsUtteranceId = null
        runCatching { tts?.stop() }
        runCatching { if (player?.isPlaying == true) player?.pause() }
        abandonAudioFocus()
        web.onPause()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        applySystemBarIcons(currentLightStatusIcons, currentLightNavIcons)
    }

    override fun onDestroy() {
        bg.shutdownNow()   // 排队任务不再执行；正在跑的任务检查中断标记后快速退出
        runCatching { fileCallback?.onReceiveValue(null) }
        fileCallback = null
        shutdownTts()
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
        const val REQ_PICK_FILE = 1001
        const val PREFS_UI = "ui_prefs"
        const val KEY_LAST_DARK = "last_dark"
        const val PACK_VERSION = "v3.8.2"

        val BG_LIGHT: Int = Color.rgb(0xF5, 0xF2, 0xEA)
        val BG_DARK: Int = Color.rgb(0x11, 0x13, 0x17)

        // 正则只编译一次：此前 audioKey 每次播放重编译、canonText 每次缓存重编译
        val RE_NON_ALNUM = Regex("[^a-z0-9]+")
        val RE_SENT_EDGE = Regex("^[.\\u2026]+|[.\\u2026]+\u0024")
        val RE_SENT_WS = Regex("[\\u00a0\\u2000-\\u200b\\u3000]")
        val RE_SENT_MULTI = Regex("\\s{2,}")
    }
}
