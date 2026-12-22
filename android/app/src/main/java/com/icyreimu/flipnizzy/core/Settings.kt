package com.icyreimu.flipnizzy.core

/** Everything you can change in Settings. Port of src/settings.js DEFAULTS, minus the desktop-only bits. */
data class Settings(
    val model: String = DEFAULT_MODEL,
    /** How much detail Gemini sees in each photo: high | medium | low. Lower uses fewer tokens. */
    val imageDetail: String = "low",
    val theme: String = "system", // system | dark | light
    val dynamicColor: Boolean = true,
    val newScanMode: String = "replace", // replace | append
    val autoFillPrice: Boolean = true,
    val saveHistory: Boolean = true,
    val haptics: Boolean = true,
    val listSort: String = "scan",
    val concurrency: Int = 2,
    val cacheMinutes: Int = 30,
    /** Which order prices are shown in, and which sites are looked up at all (see [sources]). */
    val sourceOrder: String = "ebay,cex,vinted",
    val useEbay: Boolean = true,
    val useCex: Boolean = true,
    /** Off until you want it: Vinted only has asking prices. */
    val useVinted: Boolean = false,
    val ebayCount: Int = 5,
    val ebayStat: String = "median", // median | mean
    val ebayUkOnly: Boolean = true,
    val ebayUsedOnly: Boolean = false,
    val ebayCategoryOnly: Boolean = true,
    val ebayExcludeBundles: Boolean = true,
    val ebayExcludeMulti: Boolean = true,
    val ebayIncludePostage: Boolean = false,
    val ebayFeePct: Double = 0.0,
    val ebayPostageCost: Double = 0.0,
    val targetProfit: Double = 5.0,
    /** Check GitHub for a new version when the app opens. */
    val autoUpdate: Boolean = true,
) {
    fun sanitized(): Settings = copy(
        model = model.trim().ifEmpty { DEFAULT_MODEL },
        imageDetail = imageDetail.takeIf { it in DETAILS } ?: "low",
        theme = theme.takeIf { it in THEMES } ?: "system",
        newScanMode = newScanMode.takeIf { it in SCAN_MODES } ?: "replace",
        listSort = listSort.takeIf { it in SORTS } ?: "scan",
        ebayStat = ebayStat.takeIf { it in STATS } ?: "median",
        sourceOrder = allSources.joinToString(",") { it.id },
        useEbay = useEbay || !(useCex || useVinted), // always at least one
        concurrency = concurrency.coerceIn(1, 4),
        cacheMinutes = cacheMinutes.coerceIn(0, 1440),
        ebayCount = ebayCount.coerceIn(1, 10),
        ebayFeePct = ebayFeePct.coerceIn(0.0, 60.0),
        ebayPostageCost = ebayPostageCost.coerceIn(0.0, 50.0),
        targetProfit = targetProfit.coerceIn(0.0, 10_000.0),
    )

    /** Every price source in your order. Same rules as sourceOrder() in pricing.js. */
    val allSources: List<PartKind>
        get() = (sourceOrder.split(",").mapNotNull { PartKind.parse(it.trim()) } + PartKind.entries).distinct()

    fun uses(kind: PartKind): Boolean = when (kind) {
        PartKind.EBAY -> useEbay
        PartKind.CEX -> useCex
        PartKind.VINTED -> useVinted
    }

    fun use(kind: PartKind, on: Boolean): Settings = when (kind) {
        PartKind.EBAY -> copy(useEbay = on)
        PartKind.CEX -> copy(useCex = on)
        PartKind.VINTED -> copy(useVinted = on)
    }

    /** The price sources that are switched on, in your order. Never empty. */
    val sources: List<PartKind> get() = allSources.filter(::uses).ifEmpty { listOf(PartKind.EBAY) }

    val statLabel: String get() = if (ebayStat == "mean") "average" else "median"

    companion object {
        const val DEFAULT_MODEL = "gemini-3.5-flash-lite"
        val DETAILS = listOf("high", "medium", "low")
        val THEMES = listOf("system", "dark", "light")
        val SCAN_MODES = listOf("replace", "append")
        val SORTS = listOf("scan", "value", "ebay", "cash", "vinted", "name")
        val STATS = listOf("median", "mean")
    }
}
