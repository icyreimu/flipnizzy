package com.icyreimu.flipnizzy.ui

import android.app.Application
import android.graphics.Bitmap
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.icyreimu.flipnizzy.FlipnizzyApp
import com.icyreimu.flipnizzy.LogEntry
import com.icyreimu.flipnizzy.core.CexResult
import com.icyreimu.flipnizzy.core.Condition
import com.icyreimu.flipnizzy.core.EbayResult
import com.icyreimu.flipnizzy.core.GameItem
import com.icyreimu.flipnizzy.core.Part
import com.icyreimu.flipnizzy.core.PartKind
import com.icyreimu.flipnizzy.core.Platforms
import com.icyreimu.flipnizzy.core.Pricing
import com.icyreimu.flipnizzy.core.Pricing.gbp
import com.icyreimu.flipnizzy.core.Pricing.money2
import com.icyreimu.flipnizzy.core.Pricing.signed
import com.icyreimu.flipnizzy.core.Settings
import com.icyreimu.flipnizzy.core.TtlCache
import com.icyreimu.flipnizzy.core.dataOrNull
import com.icyreimu.flipnizzy.core.isFailed
import com.icyreimu.flipnizzy.core.isLoading
import com.icyreimu.flipnizzy.data.HistoryEntry
import com.icyreimu.flipnizzy.net.GeminiClient
import com.icyreimu.flipnizzy.scrape.ChallengeException
import com.icyreimu.flipnizzy.update.Updater
import com.icyreimu.flipnizzy.core.Report
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import java.util.Locale
import java.util.UUID

enum class StatusKind { IDLE, BUSY, OK, WARN, ERROR }
data class Status(val text: String, val kind: StatusKind)

enum class Phase { IDENTIFYING, PRICING, DONE, FAILED }

data class ScanInfo(
    val id: Int,
    val preview: Bitmap?,
    val phase: Phase,
    val notes: String = "",
    val error: String? = null,
    val found: Int = 0,
    val listingPrice: Double? = null,
    val seconds: Double? = null,
)

data class ModelsState(val loading: Boolean = false, val list: List<Pair<String, String>> = emptyList(), val error: String? = null)

sealed interface UiEvent {
    data object ShowBundle : UiEvent
    data class OpenSettings(val section: String) : UiEvent
    data class Toast(val text: String) : UiEvent
    /** [watch]: a bot check that should clear by itself; the browser closes and lookups retry when it does. */
    data class OpenBrowser(val url: String, val watch: Boolean = false) : UiEvent
}

class MainViewModel(app: Application) : AndroidViewModel(app) {

    private val c = (app as FlipnizzyApp).container
    val scraper get() = c.scraper

    val settings: StateFlow<Settings> = c.settings.settings
    val apiKey: StateFlow<String> = c.settings.apiKey
    val logs: StateFlow<List<LogEntry>> = c.logs.entries

    private val _items = MutableStateFlow<List<GameItem>>(emptyList())
    val items: StateFlow<List<GameItem>> = _items.asStateFlow()

    private val _scan = MutableStateFlow<ScanInfo?>(null)
    val scan: StateFlow<ScanInfo?> = _scan.asStateFlow()

    private val _cost = MutableStateFlow<Double?>(null)
    val cost: StateFlow<Double?> = _cost.asStateFlow()

    private val _costFromListing = MutableStateFlow(false)
    val costFromListing: StateFlow<Boolean> = _costFromListing.asStateFlow()

    private val _status = MutableStateFlow(Status("Starting…", StatusKind.BUSY))
    val status: StateFlow<Status> = _status.asStateFlow()

    private val _history = MutableStateFlow<List<HistoryEntry>>(emptyList())
    val history: StateFlow<List<HistoryEntry>> = _history.asStateFlow()

    private val _models = MutableStateFlow(ModelsState())
    val models: StateFlow<ModelsState> = _models.asStateFlow()

    // A channel so events sent before the UI starts listening (e.g. a shared screenshot) aren't lost.
    private val _events = Channel<UiEvent>(Channel.BUFFERED)
    val events: Flow<UiEvent> = _events.receiveAsFlow()

    private var sessionId = newId()
    private var sessionThumb: String? = null
    private var sessionNotes = ""
    private var lastSavedSig = 0
    private var scanSeq = 0
    private val scanJobs: MutableSet<Job> = java.util.concurrent.ConcurrentHashMap.newKeySet()
    private var lastChallengeToast = 0L
    private var browserOpen = false

    private var cexSem = Semaphore(settings.value.concurrency)
    private var ebaySem = Semaphore(settings.value.concurrency)
    /** In-app updates from GitHub releases (release builds only). */
    val update: StateFlow<Updater.State> = c.updater.state

    private val cexCache = TtlCache<CexResult?>()
    private val ebayCache = TtlCache<EbayResult>()

    init {
        c.scraper.settings = settings.value
        viewModelScope.launch {
            var prev = settings.value
            settings.collect { s ->
                c.scraper.settings = s
                if (s.concurrency != prev.concurrency) {
                    cexSem = Semaphore(s.concurrency)
                    ebaySem = Semaphore(s.concurrency)
                }
                if (s.ebayFastMode != prev.ebayFastMode || s.desktopSite != prev.desktopSite) c.scraper.resetTabs()
                prev = s
            }
        }
        viewModelScope.launch { _history.value = c.history.list() }
        viewModelScope.launch {
            c.updater.cleanUp()
            if (settings.value.autoUpdate && update.value.supported) {
                delay(4_000) // let the camera start first
                val u = c.updater.check()
                if (u.status == "available" || u.status == "ready") {
                    log("info", "Flipnizzy ${u.latest} is out — open Settings → Updates to install it.")
                    _events.trySend(UiEvent.Toast("Flipnizzy ${u.latest} is available — Settings → Updates"))
                }
            }
        }
        // Saves the bundle to history once every lookup has finished, and again after edits.
        viewModelScope.launch {
            combine(_items, _cost) { list, cost -> list to cost }.collectLatest { (list, cost) ->
                delay(900)
                if (list.isEmpty() || list.any { it.cex.isLoading || it.ebay.isLoading }) return@collectLatest
                if (!settings.value.saveHistory) return@collectLatest
                val sig = (list to cost).hashCode()
                if (sig == lastSavedSig) return@collectLatest
                lastSavedSig = sig
                _history.value = c.history.save(HistoryEntry(sessionId, 0, sessionThumb, sessionNotes, cost, list))
            }
        }
        viewModelScope.launch { apiKey.collect { if (scanJobs.isEmpty()) setIdle() } }
        log("info", "Flipnizzy ready.")
    }

    // ───────────────────────── status & log ─────────────────────────

    private fun log(level: String, text: String) = c.logs.add(level, text)

    /** A short message at the bottom of the screen. */
    fun toast(text: String) {
        _events.trySend(UiEvent.Toast(text))
    }

    // ───────────────────────── bug reports ─────────────────────────

    private fun gameLine(it: GameItem): String {
        val s = settings.value
        val cex = when (val p = it.cex) {
            is Part.Ok -> p.data?.let { d -> "CeX ${Pricing.gbp(d.cash)} cash / ${Pricing.gbp(d.voucher)} voucher (${d.name})" } ?: "no CeX match"
            is Part.Failed -> "CeX error: ${p.error}"
            else -> "CeX pending"
        }
        val ebay = when (val p = it.ebay) {
            is Part.Ok -> Pricing.ebayStats(it, s)?.takeIf { st -> st.value != null }?.let { st -> "eBay ${Pricing.gbp(st.value)} from ${st.sales.size} sold" } ?: "no eBay sales"
            is Part.Failed -> "eBay error: ${p.error}"
            else -> "eBay pending"
        }
        return "${it.title} · ${it.console.ifEmpty { "?" }} · ${it.condition.label} — $cex; $ebay"
    }

    /** Everything a bug report needs, ready for [Report.issueUrl] / [Report.text]. */
    fun reportDraft(type: String, what: String, steps: String, games: Boolean, log: Boolean, device: Boolean, screenshot: Boolean): Report.Draft {
        val time = java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.UK)
        return Report.Draft(
            type = type,
            app = "Android",
            version = com.icyreimu.flipnizzy.BuildConfig.VERSION_NAME,
            device = if (device) {
                "${android.os.Build.MANUFACTURER} ${android.os.Build.MODEL} · Android ${android.os.Build.VERSION.RELEASE} (API ${android.os.Build.VERSION.SDK_INT})"
            } else {
                ""
            },
            what = what,
            steps = steps,
            games = if (games) _items.value.map(::gameLine) else emptyList(),
            log = if (log) logs.value.map { "${time.format(java.util.Date(it.t))} [${it.level}] ${it.text}" } else emptyList(),
            screenshot = screenshot,
        )
    }

    private fun setStatus(text: String, kind: StatusKind) {
        _status.value = Status(text, kind)
    }

    private fun setIdle() = if (apiKey.value.isBlank()) {
        setStatus("Add your Gemini API key in Settings", StatusKind.WARN)
    } else {
        setStatus("Ready — snap a pile of games or a listing", StatusKind.IDLE)
    }

    fun clearLogs() = c.logs.clear()

    // ───────────────────────── scanning ─────────────────────────

    /** Scan a photo or screenshot. [append] overrides the "new scan" setting for this one scan. */
    fun scanBitmap(bitmap: Bitmap, source: String, append: Boolean? = null) {
        if (apiKey.value.isBlank()) {
            setStatus("Add your Gemini API key in Settings", StatusKind.WARN)
            _events.trySend(UiEvent.OpenSettings("ai"))
            return
        }
        val add = append ?: (settings.value.newScanMode == "append")
        if (!add) startNewSession()
        val id = ++scanSeq
        val job = viewModelScope.launch {
            val t0 = System.currentTimeMillis()
            val (forAi, preview, thumb) = withContext(Dispatchers.Default) {
                Triple(
                    Images.jpeg(Images.fit(bitmap, 1600), 88),
                    Images.fit(bitmap, 1280),
                    Images.jpegBase64(bitmap, 240, 65),
                )
            }
            sessionThumb = thumb
            _scan.value = ScanInfo(id, preview, Phase.IDENTIFYING)
            log("info", "New scan #$id from $source (${bitmap.width}×${bitmap.height})")
            setStatus("Identifying games…", StatusKind.BUSY)

            val result = try {
                c.gemini.identifyGames(apiKey.value, settings.value.model, settings.value.imageDetail, forAi) { attempt ->
                    setStatus("Gemini is busy, trying again ($attempt/4)…", StatusKind.BUSY)
                    log("warn", "Gemini was busy; retrying (attempt $attempt of 4)")
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                val msg = GeminiClient.friendlyError(e)
                log("error", "Gemini: ${short(e)}")
                updateScan(id) { it.copy(phase = Phase.FAILED, error = msg) }
                setStatus(msg, StatusKind.ERROR)
                return@launch
            }

            val priceNote = result.listingPrice?.let { " Listing price ${gbp(it)}." }.orEmpty()
            val detail = settings.value.imageDetail.takeIf { it != "high" }?.let { " ($it detail)" }.orEmpty()
            log("ai", "${settings.value.model}$detail found ${plural(result.games.size, "game")} in ${System.currentTimeMillis() - t0} ms.$priceNote ${result.notes}")
            sessionNotes = result.notes
            updateScan(id) {
                it.copy(
                    phase = if (result.games.isEmpty()) Phase.DONE else Phase.PRICING,
                    notes = result.notes,
                    found = result.games.size,
                    listingPrice = result.listingPrice,
                )
            }
            if (result.games.isEmpty()) {
                setStatus("No games spotted in that picture", StatusKind.WARN)
                return@launch
            }

            val fresh = result.games.map { GameItem(newId(), it.title, it.console, it.condition, it.confidence) }
            _items.update { it + fresh }
            val listing = result.listingPrice
            if (settings.value.autoFillPrice && listing != null && (_cost.value == null || _costFromListing.value)) {
                _cost.value = listing
                _costFromListing.value = true
            }
            setStatus("Pricing ${plural(fresh.size, "game")}…", StatusKind.BUSY)
            coroutineScope { fresh.forEach { launch { priceItem(it) } } }

            val secs = (System.currentTimeMillis() - t0) / 1000.0
            val ids = fresh.map { it.id }.toSet()
            val mine = _items.value.filter { it.id in ids }
            val errors = mine.count { it.cex.isFailed } + mine.count { it.ebay.isFailed }
            updateScan(id) { it.copy(phase = Phase.DONE, seconds = secs) }
            val s = String.format(Locale.UK, "%.1f", secs)
            if (errors > 0) {
                setStatus("Done in ${s}s — ${plural(errors, "lookup")} need${if (errors == 1) "s" else ""} a retry", StatusKind.WARN)
            } else {
                setStatus("Done — ${plural(fresh.size, "game")} priced in ${s}s", StatusKind.OK)
            }
        }
        scanJobs += job
        job.invokeOnCompletion {
            scanJobs -= job
            if (scanJobs.isEmpty() && _status.value.kind == StatusKind.BUSY) setIdle()
        }
        _events.trySend(UiEvent.ShowBundle)
    }

    private fun updateScan(id: Int, f: (ScanInfo) -> ScanInfo) =
        _scan.update { cur -> if (cur != null && cur.id == id) f(cur) else cur }

    /** Runs the last picture through Gemini again (after a failed or cancelled read). */
    fun rescan() {
        val preview = _scan.value?.preview ?: return
        scanBitmap(preview, "rescan", append = _items.value.isNotEmpty())
    }

    fun cancelScans() {
        scanJobs.toList().forEach { it.cancel() }
        _scan.update { if (it != null && (it.phase == Phase.IDENTIFYING || it.phase == Phase.PRICING)) it.copy(phase = Phase.FAILED, error = "Cancelled") else it }
        setIdle()
    }

    private fun startNewSession() {
        scanJobs.toList().forEach { it.cancel() }
        _items.value = emptyList()
        _cost.value = null
        _costFromListing.value = false
        _scan.value = null
        sessionId = newId()
        sessionThumb = null
        sessionNotes = ""
    }

    fun clearAll() {
        startNewSession()
        setIdle()
    }

    // ───────────────────────── pricing ─────────────────────────

    private suspend fun priceItem(item: GameItem, force: Boolean = false, parts: Set<PartKind> = PartKind.entries.toSet()) = coroutineScope {
        val s = settings.value
        val label = item.title + if (item.console.isNotBlank()) " (${item.console})" else ""
        val ttl = s.cacheMinutes * 60_000L

        if (PartKind.CEX in parts) launch {
            setCex(item.id, Part.Loading)
            val key = "cex|${item.title}|${item.console}|${item.condition}".lowercase()
            val t0 = System.currentTimeMillis()
            try {
                val (v, cached) = cexCache.get(key, ttl, force, viewModelScope) {
                    cexSem.withPermit { c.scraper.lookupCex(item) }
                }
                setCex(item.id, Part.Ok(v))
                val what = v?.let { "${it.name} · ${gbp(it.cash)} cash / ${gbp(it.voucher)} voucher" } ?: "no match"
                log("cex", "$label → $what${if (cached) " (cached)" else " · ${System.currentTimeMillis() - t0} ms"}")
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                setCex(item.id, failure("CeX", label, e))
            }
        }

        if (PartKind.EBAY in parts) launch {
            setEbay(item.id, Part.Loading)
            val key = "ebay|${item.title}|${item.console}|${item.condition}|${c.scraper.ebaySettings(s)}".lowercase()
            val t0 = System.currentTimeMillis()
            try {
                val (v, cached) = ebayCache.get(key, ttl, force, viewModelScope) {
                    ebaySem.withPermit { c.scraper.lookupEbay(item, s) }
                }
                setEbay(item.id, Part.Ok(v))
                val skipped = if (v.skipped > 0) " (skipped ${v.skipped}${if (v.multi > 0) ", ${v.multi} \"choose your game\"" else ""})" else ""
                log("ebay", "$label → ${plural(v.sales.size, "sold listing")}$skipped${if (cached) " (cached)" else " · ${System.currentTimeMillis() - t0} ms"}")
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                setEbay(item.id, failure("eBay", label, e))
            }
        }
        Unit
    }

    private fun failure(site: String, label: String, e: Exception): Part.Failed {
        log("error", "$site lookup failed for $label: ${short(e)}")
        if (e is ChallengeException) {
            if (e.reason == "challenge") {
                // Show the check: it usually passes by itself in a visible browser, which then closes
                // and the lookups retry. Only once at a time.
                if (!browserOpen) {
                    browserOpen = true
                    log("warn", "$site is checking you're not a bot — opening it so the check can finish.")
                    _events.trySend(UiEvent.OpenBrowser(e.url, watch = true))
                }
            } else {
                val now = System.currentTimeMillis()
                if (now - lastChallengeToast > 60_000) {
                    lastChallengeToast = now
                    _events.trySend(UiEvent.Toast(short(e)))
                }
            }
            return Part.Failed(short(e), e.url, e.reason)
        }
        return Part.Failed(short(e))
    }

    // ───────────────────────── updates ─────────────────────────

    fun checkForUpdate() {
        viewModelScope.launch { c.updater.check() }
    }

    /** Downloads the new version if needed, then opens Android's installer. */
    fun installUpdate() {
        viewModelScope.launch {
            if (update.value.status != "ready" && !c.updater.download()) return@launch
            when (c.updater.install(getApplication())) {
                Updater.InstallResult.NEEDS_PERMISSION ->
                    _events.trySend(UiEvent.Toast("Allow Flipnizzy to install updates, then come back and tap Install again."))
                Updater.InstallResult.NOT_DOWNLOADED -> _events.trySend(UiEvent.Toast("The update isn't downloaded yet — try again."))
                Updater.InstallResult.STARTED -> Unit
            }
        }
    }

    private fun setCex(id: String, p: Part<CexResult>) = _items.update { l -> l.map { if (it.id == id) it.copy(cex = p) else it } }
    private fun setEbay(id: String, p: Part<EbayResult>) = _items.update { l -> l.map { if (it.id == id) it.copy(ebay = p) else it } }

    // ───────────────────────── list actions ─────────────────────────

    fun addManual(title: String, console: String, condition: Condition) {
        val t = title.replace(Regex("""\s+"""), " ").trim().take(140)
        if (t.isEmpty()) return
        val item = GameItem(newId(), t, Platforms.canonical(console).take(60), condition, 1.0)
        _items.update { it + item }
        viewModelScope.launch { priceItem(item) }
    }

    fun editItem(id: String, title: String, console: String, condition: Condition) {
        val t = title.replace(Regex("""\s+"""), " ").trim().take(140)
        if (t.isEmpty()) return
        var updated: GameItem? = null
        _items.update { l ->
            l.map {
                if (it.id != id) it else it.copy(
                    title = t,
                    console = Platforms.canonical(console).take(60),
                    condition = condition,
                    confidence = 1.0,
                    cex = Part.Loading,
                    ebay = Part.Loading,
                ).also { u -> updated = u }
            }
        }
        updated?.let { u -> viewModelScope.launch { priceItem(u, force = true) } }
    }

    /** Retry one half (or the failed halves) of a game. */
    fun retry(id: String, part: PartKind? = null) {
        val item = _items.value.firstOrNull { it.id == id } ?: return
        val parts = part?.let { setOf(it) } ?: buildSet {
            if (item.cex.isFailed) add(PartKind.CEX)
            if (item.ebay.isFailed) add(PartKind.EBAY)
        }.ifEmpty { PartKind.entries.toSet() }
        viewModelScope.launch { priceItem(item, force = true, parts = parts) }
    }

    fun retryFailed() {
        _items.value.filter { it.cex.isFailed || it.ebay.isFailed }.forEach { retry(it.id) }
    }

    fun removeItem(id: String) = _items.update { l -> l.filterNot { it.id == id } }

    fun setIncluded(id: String, included: Boolean) =
        _items.update { l -> l.map { if (it.id == id) it.copy(included = included) else it } }

    fun setCostText(text: String) {
        val v = text.replace("£", "").replace(",", "").trim().toDoubleOrNull()?.takeIf { it.isFinite() && it >= 0 }
        _cost.value = v
        _costFromListing.value = false
    }

    fun updateSettings(transform: (Settings) -> Settings) {
        c.settings.update(transform)
    }

    fun setApiKey(key: String) {
        c.settings.setApiKey(key)
        _models.value = ModelsState()
    }

    fun loadModels() {
        val key = apiKey.value
        if (key.isBlank()) {
            _models.value = ModelsState(error = "Add your API key first.")
            return
        }
        _models.value = ModelsState(loading = true)
        viewModelScope.launch {
            _models.value = try {
                ModelsState(list = c.gemini.listModels(key))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                ModelsState(error = GeminiClient.friendlyError(e))
            }
        }
    }

    fun clearCache() = viewModelScope.launch {
        cexCache.clear()
        ebayCache.clear()
        log("info", "Price cache cleared.")
        _events.trySend(UiEvent.Toast("Price cache cleared"))
    }

    fun openBrowser(url: String, watch: Boolean = false) {
        browserOpen = true
        _events.trySend(UiEvent.OpenBrowser(url, watch))
    }

    /**
     * The browser closed — the check passed, or you signed in / solved it and closed it. Lookups that
     * were waiting on the browser retry by themselves.
     */
    fun onBrowserClosed(cleared: Boolean) {
        browserOpen = false
        c.scraper.clearChecks()
        val waiting = _items.value.filter { (it.cex as? Part.Failed)?.challengeUrl != null || (it.ebay as? Part.Failed)?.challengeUrl != null }
        if (waiting.isEmpty()) return
        log("info", (if (cleared) "Check passed" else "Browser closed") + " — retrying ${plural(waiting.size, "lookup")}.")
        for (item in waiting) {
            val parts = buildSet {
                if ((item.cex as? Part.Failed)?.challengeUrl != null) add(PartKind.CEX)
                if ((item.ebay as? Part.Failed)?.challengeUrl != null) add(PartKind.EBAY)
            }
            viewModelScope.launch { priceItem(item, force = true, parts = parts) }
        }
    }

    // ───────────────────────── history ─────────────────────────

    fun restore(entry: HistoryEntry) {
        startNewSession()
        sessionId = entry.id
        sessionThumb = entry.thumb
        sessionNotes = entry.notes
        _items.value = entry.items
        _cost.value = entry.cost
        lastSavedSig = (entry.items to entry.cost).hashCode()
        _scan.value = ScanInfo(++scanSeq, Images.fromBase64(entry.thumb), Phase.DONE, notes = entry.notes, found = entry.items.size)
        setIdle()
        _events.trySend(UiEvent.ShowBundle)
    }

    fun deleteHistory(id: String) = viewModelScope.launch { _history.value = c.history.remove(id) }
    fun clearHistory() = viewModelScope.launch { _history.value = c.history.clear() }

    // ───────────────────────── summary & CSV ─────────────────────────

    fun summaryText(): String {
        val s = settings.value
        val lines = mutableListOf("Flipnizzy — bundle summary", "")
        val included = _items.value.filter { it.included }
        for (it in included) {
            val cex = it.cex.dataOrNull()
            val st = Pricing.ebayStats(it, s)
            val cond = if (it.condition != Condition.BOXED) " [${it.condition.label}]" else ""
            val console = if (it.console.isNotBlank()) " (${it.console})" else ""
            val cexText = cex?.let { c -> "${gbp(c.cash)} cash / ${gbp(c.voucher)} voucher" } ?: "n/a"
            lines += "• ${cex?.name ?: it.title}$console$cond — CeX $cexText — eBay ${st?.value?.let { v -> gbp(v) } ?: "n/a"}"
        }
        val t = Pricing.totals(included, s)
        lines += ""
        lines += "TOTAL (${t.n} games) — CeX ${gbp(t.cash)} cash / ${gbp(t.voucher)} voucher — eBay ${gbp(t.ebay)} (${s.statLabel})"
        val cost = _cost.value
        val v = Pricing.verdict(t, cost, s.targetProfit)
        if (t.n > 0 && v.value > 0) lines += "Max offer for ${gbp(s.targetProfit)} profit: ${gbp(maxOf(0.0, v.maxOffer))} (via ${v.route})"
        if (cost != null) {
            lines += "Bundle price ${gbp(cost)} → cash ${signed(t.cash - cost)}, voucher ${signed(t.voucher - cost)}, eBay ${signed(t.ebayNet - cost)}"
        }
        return lines.joinToString("\n")
    }

    fun csv(): String {
        val s = settings.value
        fun cell(v: Any?): String {
            val str = v?.toString().orEmpty()
            return if (Regex("""[",\r\n]""").containsMatchIn(str)) "\"" + str.replace("\"", "\"\"") + "\"" else str
        }
        val rows = mutableListOf(
            listOf(
                "Game", "AI read", "Console", "Condition", "In totals", "CeX cash", "CeX voucher", "CeX sells",
                "eBay median", "eBay average", "eBay sales used", "CeX link", "eBay link",
            ),
        )
        for (it in _items.value) {
            val cex = it.cex.dataOrNull()
            val st = Pricing.ebayStats(it, s)
            rows += listOf(
                cex?.name ?: it.title,
                it.title,
                it.console,
                it.condition.label,
                if (it.included) "yes" else "no",
                cex?.let { c -> money2(c.cash) }.orEmpty(),
                cex?.let { c -> money2(c.voucher) }.orEmpty(),
                cex?.sell?.takeIf { v -> v > 0 }?.let { v -> money2(v) }.orEmpty(),
                money2(st?.median),
                money2(st?.mean),
                (st?.sales?.size ?: 0).toString(),
                cex?.url ?: cexSearchUrl(it),
                it.ebay.dataOrNull()?.url.orEmpty(),
            )
        }
        val included = _items.value.filter { it.included }
        val t = Pricing.totals(included, s)
        val v = Pricing.verdict(t, _cost.value, s.targetProfit)
        rows += emptyList<String>()
        rows += listOf("TOTAL", "", "", "", t.n.toString(), money2(t.cash), money2(t.voucher), "", money2(t.ebay))
        _cost.value?.let { rows += listOf("Bundle price", "", "", "", "", money2(it)) }
        if (t.n > 0 && v.value > 0) {
            rows += listOf("Max offer (for ${gbp(s.targetProfit)} profit via ${v.route})", "", "", "", "", money2(maxOf(0.0, v.maxOffer)))
        }
        return "﻿" + rows.joinToString("\r\n") { r -> r.joinToString(",") { cell(it) } }
    }

    companion object {
        fun newId(): String = UUID.randomUUID().toString()
        fun plural(n: Int, word: String) = "$n $word${if (n == 1) "" else "s"}"
        fun short(e: Throwable): String {
            val m = (e.message ?: e.toString()).lineSequence().first()
            return if (m.length > 160) m.take(160) + "…" else m
        }
        fun cexSearchUrl(it: GameItem) =
            "https://uk.webuy.com/sell/search?stext=" + android.net.Uri.encode(listOf(it.title, it.console).filter { s -> s.isNotBlank() }.joinToString(" "))
    }
}
