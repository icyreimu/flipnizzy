package com.icyreimu.flipnizzy.core

enum class Condition(val label: String) {
    BOXED("Boxed"),
    LOOSE_CARTRIDGE("Cart only"),
    LOOSE_DISC("Disc only");

    companion object {
        fun parse(s: String?): Condition = entries.firstOrNull { it.name == s } ?: BOXED
    }
}

enum class PartKind { CEX, EBAY }

/** One CeX trade-in match. */
data class CexResult(
    val name: String,
    val platform: String,
    val cash: Double,
    val voucher: Double,
    val sell: Double,
    val image: String,
    val url: String,
    val via: String,
)

/** One eBay sold listing. */
data class Sale(
    val price: Double,
    val postage: Double?,
    val range: Boolean,
    val date: String,
    val link: String,
    val title: String,
    val bestOffer: Boolean,
)

data class EbayResult(
    val url: String,
    val sales: List<Sale>,
    val skipped: Int,
    val multi: Int,
)

/** State of one half of a game's lookup. `Ok(null)` means "looked, nothing found". */
sealed interface Part<out T> {
    data object Loading : Part<Nothing>
    data class Ok<T>(val data: T?) : Part<T>
    /** [challengeUrl] is set when the person can fix it in the browser; [reason] is challenge | signin | blocked. */
    data class Failed(val error: String, val challengeUrl: String? = null, val reason: String = "") : Part<Nothing>
}

val Part<*>.isLoading get() = this is Part.Loading
val Part<*>.isFailed get() = this is Part.Failed
fun <T> Part<T>.dataOrNull(): T? = (this as? Part.Ok<T>)?.data

data class GameItem(
    val id: String,
    val title: String,
    val console: String,
    val condition: Condition,
    val confidence: Double,
    val cex: Part<CexResult> = Part.Loading,
    val ebay: Part<EbayResult> = Part.Loading,
    val included: Boolean = true,
) {
    val displayName: String get() = cex.dataOrNull()?.name ?: title
    val platform: String get() = console.ifBlank { cex.dataOrNull()?.platform.orEmpty() }
}

/** What Gemini saw in a picture. */
data class Identified(
    val title: String,
    val console: String,
    val condition: Condition,
    val confidence: Double,
)

data class ScanResult(
    val games: List<Identified>,
    val listingPrice: Double?,
    val notes: String,
)
