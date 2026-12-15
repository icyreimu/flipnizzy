package com.icyreimu.flipnizzy.scrape

import com.icyreimu.flipnizzy.core.quietly
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.icyreimu.flipnizzy.core.CexResult
import com.icyreimu.flipnizzy.core.GameItem
import com.icyreimu.flipnizzy.core.Sale
import com.icyreimu.flipnizzy.core.EbayResult
import com.icyreimu.flipnizzy.core.Settings
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.IOException
import kotlin.coroutines.resume

/**
 * A site needs the person: a Cloudflare check on CeX, eBay's bot check, eBay's sign-in page, or eBay's
 * "Something went wrong" block. [reason] is challenge | signin | blocked.
 */
class ChallengeException(val site: String, val url: String, val reason: String, message: String) : IOException(message)

/**
 * A small pool of hidden WebViews ("tabs") that load the real CeX and eBay pages and read them with
 * shared/runtime/scraper/flip-scraper.js — the same script the desktop app runs, so a fix to how a
 * page is read lands in both apps.
 * Cookies (your eBay login, Cloudflare clearance) are shared with the in-app browser screen.
 */
class WebScraper(private val app: Context, private val log: (level: String, text: String) -> Unit) {

    enum class Kind { CEX, EBAY }

    private inner class Tab(val kind: Kind, val web: WebView) {
        var busy = false
        var dead = false
        var retired = false
        var mainFrameError: String? = null
    }

    private val tabs = mutableMapOf<Kind, MutableList<Tab>>()
    private val scripts = mutableMapOf<String, String>()

    /** The shared scraper plus the console list it needs, ready to inject. */
    private val scraperJs: String by lazy {
        val platforms = JSONObject(script("platforms.json")).getJSONArray("platforms")
        "window.FZ_PLATFORMS=$platforms;\n${script("scraper/flip-scraper.js")}"
    }

    @Volatile var settings: Settings = Settings()

    /** Hidden host the tabs live in once the UI attaches it (WebViews render more reliably in a window). */
    val host: FrameLayout by lazy { FrameLayout(app) }

    private fun script(name: String): String =
        scripts.getOrPut(name) { app.assets.open(name).bufferedReader().use { it.readText() } }

    // ───────────────────────── user agent ─────────────────────────

    private val defaultUa: String by lazy { runCatching { WebSettings.getDefaultUserAgent(app) }.getOrDefault("") }

    /**
     * CeX: desktop Chrome UA (the pages the desktop app parsed) unless "Request desktop CeX pages" is off.
     * eBay: always the phone's real, unmodified WebView identity. eBay compares the user agent with the
     * browser's other signals and serves "Something went wrong on our end" when they don't match.
     */
    fun userAgent(kind: Kind): String {
        if (kind == Kind.EBAY || !settings.desktopSite) return defaultUa
        val major = Regex("""Chrome/(\d+)""").find(defaultUa)?.groupValues?.get(1) ?: "140"
        return "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/$major.0.0.0 Safari/537.36"
    }

    /** For the in-app browser: same identity as the scraper uses for that site, so logins and clearances carry over. */
    fun configureFor(web: WebView, url: String) =
        configure(web, if ("webuy.com" in url) Kind.CEX else Kind.EBAY)

    @SuppressLint("SetJavaScriptEnabled")
    fun configure(web: WebView, kind: Kind, blockImages: Boolean = false) {
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            loadsImagesAutomatically = !blockImages
            blockNetworkImage = blockImages
            mediaPlaybackRequiresUserGesture = true
            useWideViewPort = true
            loadWithOverviewMode = true
            userAgentString = userAgent(kind)
        }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)
    }

    /**
     * Android blocks plain http:// pages (ERR_CLEARTEXT_NOT_PERMITTED). CeX and eBay sometimes redirect
     * through http://, so load the https:// version of the same address instead. True if it did.
     */
    fun upgradeToHttps(view: WebView, request: WebResourceRequest): Boolean {
        val url = request.url
        if (!request.isForMainFrame || url.scheme != "http") return false
        view.loadUrl(url.buildUpon().scheme("https").build().toString())
        return true
    }

    // ───────────────────────── tabs ─────────────────────────

    private fun createTab(kind: Kind): Tab {
        val web = WebView(app)
        configure(web, kind, blockImages = kind == Kind.EBAY && settings.ebayFastMode)
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
        web.isFocusable = false
        web.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        val tab = Tab(kind, web)

        val hookViaApi = kind == Kind.CEX && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
        if (hookViaApi) {
            quietly { WebViewCompat.addDocumentStartJavaScript(web, script("scraper/cex-hook.js"), setOf("https://uk.webuy.com")) }
        }
        web.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                // Older WebViews: best effort, early enough to catch most of the page's requests.
                if (kind == Kind.CEX && !hookViaApi) view.evaluateJavascript(script("scraper/cex-hook.js"), null)
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (upgradeToHttps(view, request)) {
                    tab.mainFrameError = null
                    return true
                }
                return false
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (!request.isForMainFrame) return
                if (upgradeToHttps(view, request)) return // CeX/eBay bounced through http:// — retry over https
                tab.mainFrameError = error.description?.toString() ?: "page failed to load"
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                tab.dead = true
                (view.parent as? ViewGroup)?.removeView(view)
                view.destroy()
                log("warn", "A scraper page crashed — it'll be replaced on the next lookup.")
                return true
            }
        }
        // Give it a real viewport even before the hidden host is attached to the window.
        web.measure(
            View.MeasureSpec.makeMeasureSpec(1280, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(2000, View.MeasureSpec.EXACTLY),
        )
        web.layout(0, 0, 1280, 2000)
        host.addView(web, FrameLayout.LayoutParams(1280, 2000))
        web.loadUrl("about:blank")
        return tab
    }

    private suspend fun <T> withTab(kind: Kind, block: suspend (Tab) -> T): T = withContext(Dispatchers.Main) {
        val pool = tabs.getOrPut(kind) { mutableListOf() }
        pool.removeAll { it.dead }
        val tab = pool.firstOrNull { !it.busy && !it.retired } ?: createTab(kind).also { pool += it }
        tab.busy = true
        try {
            block(tab)
        } finally {
            tab.busy = false
            if (tab.retired && !tab.dead) destroy(tab)
        }
    }

    private fun destroy(tab: Tab) {
        tab.dead = true
        tabs[tab.kind]?.remove(tab)
        quietly {
            host.removeView(tab.web)
            tab.web.stopLoading()
            tab.web.destroy()
        }
    }

    /** Settings that change how pages load (fast mode, desktop site) apply to fresh tabs. */
    suspend fun resetTabs() = withContext(Dispatchers.Main) {
        for (tab in tabs.values.flatten()) {
            tab.retired = true
            if (!tab.busy) destroy(tab)
        }
    }

    private fun Tab.navigate(url: String) {
        mainFrameError = null
        web.evaluateJavascript("window.__fzStale = true;", null)
        web.loadUrl(url)
    }

    /**
     * Sites waiting on a bot check, with the page to solve it on. While CeX (or eBay) is showing one,
     * the other games fail straight away with the same Solve button instead of each opening the site
     * and waiting. Cleared when the check passes in the browser or the browser is closed.
     */
    private val waitingOn = java.util.concurrent.ConcurrentHashMap<Kind, String>()

    fun clearChecks() = waitingOn.clear()

    private fun checkMessage(kind: Kind) = if (kind == Kind.CEX) {
        "CeX is checking you're not a bot — it usually clears by itself in the browser that opened."
    } else {
        "eBay is showing a bot check — complete it in the browser that opened."
    }

    /** Is the bot check still showing in this (visible) WebView? "challenge", "clear" or "loading". */
    suspend fun pageCheck(web: WebView): String = withContext(Dispatchers.Main) {
        callIn(web, "pageCheck()")?.optString("status", "loading") ?: "loading"
    }

    /** Runs `window.FlipScraper.<expr>` in the page (injecting the script first if needed) and returns its JSON. */
    private suspend fun Tab.call(expr: String): JSONObject? {
        if (dead) throw IOException("The scraper page crashed — press Retry.")
        return callIn(web, expr)
    }

    private suspend fun callIn(web: WebView, expr: String): JSONObject? {
        val js = "(function(){try{if(!window.FlipScraper){$scraperJs\n}return JSON.stringify(window.FlipScraper.$expr);}" +
            "catch(e){return JSON.stringify({status:'error',error:String(e&&e.message||e)});}})()"
        val raw = suspendCancellableCoroutine { cont ->
            web.evaluateJavascript(js) { result -> if (cont.isActive) cont.resume(result) }
        }
        // evaluateJavascript hands back the returned string JSON-encoded, so it is decoded twice.
        val text = runCatching { JSONTokener(raw).nextValue() as? String }.getOrNull() ?: return null
        return runCatching { JSONObject(text) }.getOrNull()
    }

    private fun now() = System.currentTimeMillis()

    private fun query(item: GameItem) = JSONObject()
        .put("title", item.title)
        .put("console", item.console)
        .put("condition", item.condition.name)

    /** The eBay settings that change which listings count (the cache key includes them too). */
    fun ebaySettings(s: Settings): JSONObject = JSONObject()
        .put("ebayUkOnly", s.ebayUkOnly)
        .put("ebayUsedOnly", s.ebayUsedOnly)
        .put("ebayCategoryOnly", s.ebayCategoryOnly)
        .put("ebayExcludeBundles", s.ebayExcludeBundles)
        .put("ebayExcludeMulti", s.ebayExcludeMulti)

    /**
     * Opens [url] and reads it until the shared script says it's done. Waits: 25 s for the page to load,
     * then [readyMs] for results to render, and [humanMs] for a bot check to clear by itself.
     */
    private suspend fun Tab.visit(kind: Kind, url: String, q: JSONObject, s: JSONObject): JSONObject {
        val site = if (kind == Kind.CEX) "CeX" else "eBay"
        val id = if (kind == Kind.CEX) "cex" else "ebay"
        // A real check rarely clears in a hidden page, so don't wait long before showing it to the person.
        val (readyMs, humanMs) = if (kind == Kind.CEX) 9_000L to 6_000L else 8_000L to 6_000L
        navigate(url)
        val loadDeadline = now() + 25_000
        var readyDeadline = 0L
        var humanDeadline = 0L
        while (true) {
            mainFrameError?.let { throw IOException("Couldn't load $site: $it") }
            val r = call("read('$id',$q,$s,false)") ?: JSONObject().put("status", "stale")
            val here = r.optString("href").ifEmpty { url }
            when (r.optString("status", "stale")) {
                "done" -> return r
                "stale" -> if (now() > loadDeadline) throw IOException("$site took too long to load.")
                "loading" -> {
                    if (readyDeadline == 0L) readyDeadline = now() + readyMs
                    if (now() > readyDeadline) {
                        val last = call("read('$id',$q,$s,true)")
                        if (last?.optString("status") == "done") return last
                        throw IOException("$site took too long to load.")
                    }
                }
                "challenge" -> {
                    // Cloudflare and eBay's check usually clear themselves within a few seconds.
                    if (humanDeadline == 0L) humanDeadline = now() + humanMs
                    if (now() > humanDeadline) {
                        waitingOn[kind] = here
                        throw ChallengeException(id, here, "challenge", checkMessage(kind))
                    }
                    delay(500)
                    continue
                }
                "signin" -> throw ChallengeException(
                    id, here, "signin",
                    "eBay only shows sold prices when you're signed in — tap Sign in (tick \"Stay signed in\"), then Retry.",
                )
                "blocked" -> throw ChallengeException(
                    id, here, "blocked",
                    "eBay showed \"Something went wrong\" (usually a short block) — wait a minute and Retry, or tap Open to check it.",
                )
                "neterror" -> throw IOException("Couldn't load $site — check your internet connection.")
                "error" -> throw IOException("$site page script failed: ${r.optString("error", "unknown error")}")
            }
            delay(150)
        }
    }

    /** The pages to open, in order, as the shared script plans them (planning needs no page). */
    private suspend fun Tab.plan(kind: Kind, q: JSONObject, s: JSONObject): List<String> {
        val id = if (kind == Kind.CEX) "cex" else "ebay"
        val urls = call("plan('$id',$q,$s)")?.optJSONArray("urls") ?: throw IOException("Couldn't plan the ${kind.name} lookup.")
        return (0 until urls.length()).map { urls.getString(it) }
    }

    // ───────────────────────── lookups ─────────────────────────

    /** Searches CeX with the console first, then the title alone. Null when nothing matched. */
    private fun failFastIfWaiting(kind: Kind) {
        waitingOn[kind]?.let { url -> throw ChallengeException(if (kind == Kind.CEX) "cex" else "ebay", url, "challenge", checkMessage(kind)) }
    }

    suspend fun lookupCex(item: GameItem): CexResult? = withTab(Kind.CEX) { tab ->
        failFastIfWaiting(Kind.CEX)
        val q = query(item)
        for (url in tab.plan(Kind.CEX, q, JSONObject())) {
            val r = tab.visit(Kind.CEX, url, q, JSONObject())
            val o = r.optJSONObject("result") ?: continue
            return@withTab CexResult(
                name = o.optString("name"),
                platform = o.optString("platform"),
                cash = o.optDouble("cash", 0.0),
                voucher = o.optDouble("voucher", 0.0),
                sell = o.optDouble("sell", 0.0),
                image = o.optString("image"),
                url = o.optString("url").ifEmpty { url },
                via = o.optString("via", r.optString("via")),
            )
        }
        null
    }

    /** Recent sold eBay listings that match, after the shared filters. */
    suspend fun lookupEbay(item: GameItem, s: Settings): EbayResult = withTab(Kind.EBAY) { tab ->
        failFastIfWaiting(Kind.EBAY)
        val q = query(item)
        val es = ebaySettings(s)
        val url = tab.plan(Kind.EBAY, q, es).first()
        val r = tab.visit(Kind.EBAY, url, q, es)
        r.optJSONObject("debug")?.let { d ->
            // Page loaded but no listings were recognised — say what eBay actually showed.
            log(
                "warn",
                "eBay page for \"${item.title}\" had no readable listings — page title \"${d.optString("title")}\", " +
                    "${d.optInt("links")} listing links, layout ${d.optString("mode").ifEmpty { "unknown" }}, " +
                    "url ${d.optString("url")}. Starts: ${d.optString("body").take(160)}",
            )
        }
        val o = r.optJSONObject("result") ?: JSONObject()
        val arr = o.optJSONArray("sales") ?: JSONArray()
        EbayResult(
            url = o.optString("url").ifEmpty { url },
            sales = (0 until arr.length()).mapNotNull { i ->
                val x = arr.optJSONObject(i) ?: return@mapNotNull null
                Sale(
                    price = x.optDouble("price", 0.0),
                    postage = if (x.isNull("postage")) null else x.optDouble("postage"),
                    range = x.optBoolean("range"),
                    date = x.optString("date"),
                    link = x.optString("link"),
                    title = x.optString("title"),
                    bestOffer = x.optBoolean("bestOffer"),
                )
            },
            skipped = o.optInt("skipped"),
            multi = o.optInt("multi"),
        )
    }
}
