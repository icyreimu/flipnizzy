package com.icyreimu.flipnizzy.core

import java.util.Locale
import kotlin.math.abs

/** Shared price maths. Port of renderer/pricing.js. */
object Pricing {

    fun median(a: List<Double>): Double? {
        if (a.isEmpty()) return null
        val s = a.sorted()
        val m = s.size / 2
        return if (s.size % 2 == 1) s[m] else (s[m - 1] + s[m]) / 2
    }

    fun mean(a: List<Double>): Double? = if (a.isEmpty()) null else a.sum() / a.size

    data class EbayStats(val sales: List<Sale>, val median: Double?, val mean: Double?, val value: Double?)

    /** eBay figures for one game from its sold listings, using your settings. */
    fun ebayStats(sales: List<Sale>?, s: Settings): EbayStats {
        val used = sales.orEmpty().take(s.ebayCount)
        val prices = used.map { it.price + if (s.ebayIncludePostage) (it.postage ?: 0.0) else 0.0 }
        val md = median(prices)
        val mn = mean(prices)
        return EbayStats(used, md, mn, if (s.ebayStat == "mean") mn else md)
    }

    fun ebayStats(item: GameItem, s: Settings): EbayStats? =
        (item.ebay as? Part.Ok)?.data?.let { ebayStats(it.sales, s) }

    data class VintedStats(val listings: List<VintedListing>, val count: Int, val low: Double?, val value: Double?)

    /**
     * Vinted figures for one game from the listings that are up now. These are asking prices, not sales:
     * value is the median of every match, and listings are the cheapest few (what you'd be up against).
     */
    fun vintedStats(listings: List<VintedListing>?, s: Settings): VintedStats {
        val all = listings.orEmpty()
        val cheapest = all.sortedBy { it.price } // stable: ties keep Vinted's order
        return VintedStats(cheapest.take(s.ebayCount), all.size, cheapest.firstOrNull()?.price, median(all.map { it.price }))
    }

    fun vintedStats(item: GameItem, s: Settings): VintedStats? =
        item.vinted.dataOrNull()?.let { vintedStats(it.listings, s) }

    data class Totals(
        val n: Int,
        val cash: Double,
        val voucher: Double,
        val ebay: Double,
        val ebayNet: Double,
        val ebayCount: Int,
        val vinted: Double = 0.0,
        val vintedCount: Int = 0,
    )

    /** Only the games counted in the totals. Sources that are switched off count for nothing. */
    fun totals(items: List<GameItem>, s: Settings): Totals {
        var cash = 0.0
        var voucher = 0.0
        var ebay = 0.0
        var ebayCount = 0
        var vinted = 0.0
        var vintedCount = 0
        val on = s.sources
        for (it in items) {
            if (PartKind.CEX in on) it.cex.dataOrNull()?.let { c ->
                cash += c.cash
                voucher += c.voucher
            }
            if (PartKind.EBAY in on) it.ebay.dataOrNull()?.let { e ->
                val v = ebayStats(e.sales, s).value
                if (v != null) {
                    ebay += v
                    ebayCount++
                }
            }
            if (PartKind.VINTED in on) vintedStats(it, s)?.value?.let { v ->
                vinted += v
                vintedCount++
            }
        }
        val ebayNet = ebay * (1 - s.ebayFeePct / 100) - s.ebayPostageCost * ebayCount
        return Totals(items.size, cash, voucher, ebay, ebayNet, ebayCount, vinted, vintedCount)
    }

    enum class Kind(val title: String) { GOOD("Good flip"), THIN("Thin margin"), BAD("Pass") }

    data class Verdict(
        val route: String,
        val value: Double,
        val maxOffer: Double,
        val profit: Double? = null,
        val pct: Int? = null,
        val kind: Kind? = null,
    )

    /** Best selling route (Vinted isn't one: asking prices aren't sales), the most you can pay for the target profit, and (with a price) the verdict. */
    fun verdict(t: Totals, cost: Double?, target: Double): Verdict {
        val routes = listOf("CeX cash" to t.cash, "CeX voucher" to t.voucher, "eBay" to t.ebayNet)
        var best = routes[0]
        for (r in routes.drop(1)) if (r.second > best.second) best = r
        val (route, value) = best
        val maxOffer = value - target
        if (cost == null || !cost.isFinite()) return Verdict(route, value, maxOffer)
        val profit = value - cost
        val pct = if (cost > 0) Math.round((profit / cost) * 100).toInt() else null
        val kind = when {
            profit > 0 && profit >= target -> Kind.GOOD
            profit > 0 -> Kind.THIN
            else -> Kind.BAD
        }
        return Verdict(route, value, maxOffer, profit, pct, kind)
    }

    /** Value used for "best value" sorting and the "top games" summary. */
    fun bestValue(it: GameItem, s: Settings): Double {
        val cex = it.cex.dataOrNull().takeIf { PartKind.CEX in s.sources }
        val ebay = sortValue(it, "ebay", s)
        val cash = cex?.cash ?: -1.0
        return maxOf(ebay, cash, cex?.voucher ?: -1.0)
    }

    fun sortValue(it: GameItem, key: String, s: Settings): Double = when (key) {
        "ebay" -> ebayStats(it, s)?.value.takeIf { PartKind.EBAY in s.sources } ?: -1.0
        "cash" -> it.cex.dataOrNull()?.cash.takeIf { PartKind.CEX in s.sources } ?: -1.0
        "vinted" -> vintedStats(it, s)?.value.takeIf { PartKind.VINTED in s.sources } ?: -1.0
        else -> bestValue(it, s)
    }

    fun sorted(items: List<GameItem>, key: String, s: Settings): List<GameItem> = when (key) {
        "name" -> items.sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.displayName })
        "value", "ebay", "cash", "vinted" -> items.sortedByDescending { sortValue(it, key, s) } // stable: ties keep scan order
        else -> items
    }

    fun gbp(n: Double?): String =
        if (n == null || !n.isFinite()) "—" else "£" + String.format(Locale.UK, "%.2f", n)

    fun signed(n: Double): String =
        (if (n >= 0) "+" else "−") + "£" + String.format(Locale.UK, "%.2f", abs(n))

    fun money2(n: Double?): String =
        if (n == null || !n.isFinite()) "" else String.format(Locale.UK, "%.2f", n)
}
