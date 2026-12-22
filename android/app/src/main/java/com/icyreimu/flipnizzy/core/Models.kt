package com.icyreimu.flipnizzy.core

enum class Condition(val label: String) {
    BOXED("Boxed"),
    LOOSE_CARTRIDGE("Cart only"),
    LOOSE_DISC("Disc only");

    companion object {
        fun parse(s: String?): Condition = entries.firstOrNull { it.name == s } ?: BOXED
    }
}

/** A place prices come from. [id] is its name in the shared script and in saved settings; this is the default order. */
enum class PartKind(val id: String, val label: String) {
    EBAY("ebay", "eBay"),
    CEX("cex", "CeX"),
    VINTED("vinted", "Vinted");

    companion object {
        fun parse(id: String): PartKind? = entries.firstOrNull { it.id == id }
    }
}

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

/** One Vinted listing that's for sale now: an asking price, not a sale. */
data class VintedListing(
    val price: Double,
    val title: String,
    val condition: String,
    val link: String,
)

data class VintedResult(
    val url: String,
    val listings: List<VintedListing>,
    val skipped: Int,
)

/** State of a game's lookup on one site. `Ok(null)` means "looked, nothing found". */
sealed interface Part<out T> {
    /** Never looked up: the source was switched off. */
    data object Off : Part<Nothing>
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
    val cex: Part<CexResult> = Part.Off,
    val ebay: Part<EbayResult> = Part.Off,
    val vinted: Part<VintedResult> = Part.Off,
    val included: Boolean = true,
) {
    val displayName: String get() = cex.dataOrNull()?.name ?: title
    val platform: String get() = console.ifBlank { cex.dataOrNull()?.platform.orEmpty() }

    fun part(kind: PartKind): Part<*> = when (kind) {
        PartKind.EBAY -> ebay
        PartKind.CEX -> cex
        PartKind.VINTED -> vinted
    }

    /** The same game with [kinds] about to be looked up. */
    fun loading(kinds: Collection<PartKind>): GameItem = copy(
        ebay = if (PartKind.EBAY in kinds) Part.Loading else ebay,
        cex = if (PartKind.CEX in kinds) Part.Loading else cex,
        vinted = if (PartKind.VINTED in kinds) Part.Loading else vinted,
    )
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
