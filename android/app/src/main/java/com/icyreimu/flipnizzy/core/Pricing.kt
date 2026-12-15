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

    data class Totals(
        val n: Int,
        val cash: Double,
        val voucher: Double,
        val ebay: Double,
        val ebayNet: Double,
        val ebayCount: Int,
    )

    /** Only the games counted in the totals. */
    fun totals(items: List<GameItem>, s: Settings): Totals {
        var cash = 0.0
        var voucher = 0.0
        var ebay = 0.0
        var ebayCount = 0
        for (it in items) {
            it.cex.dataOrNull()?.let { c ->
                cash += c.cash
                voucher += c.voucher
            }
            it.ebay.dataOrNull()?.let { e ->
                val v = ebayStats(e.sales, s).value
                if (v != null) {
                    ebay += v
                    ebayCount++
                }
            }
        }
        val ebayNet = ebay * (1 - s.ebayFeePct / 100) - s.ebayPostageCost * ebayCount
        return Totals(items.size, cash, voucher, ebay, ebayNet, ebayCount)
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

    /** Best selling route, the most you can pay for the target profit, and (with a price) the verdict. */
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
        val cex = it.cex.dataOrNull()
        val ebay = ebayStats(it, s)?.value ?: -1.0
        val cash = cex?.cash ?: -1.0
        return maxOf(ebay, cash, cex?.voucher ?: -1.0)
    }

    fun sortValue(it: GameItem, key: String, s: Settings): Double = when (key) {
        "ebay" -> ebayStats(it, s)?.value ?: -1.0
        "cash" -> it.cex.dataOrNull()?.cash ?: -1.0
        else -> bestValue(it, s)
    }

    fun sorted(items: List<GameItem>, key: String, s: Settings): List<GameItem> = when (key) {
        "name" -> items.sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.displayName })
        "value", "ebay", "cash" -> items.sortedByDescending { sortValue(it, key, s) } // stable: ties keep scan order
        else -> items
    }

    fun gbp(n: Double?): String =
        if (n == null || !n.isFinite()) "—" else "£" + String.format(Locale.UK, "%.2f", n)

    fun signed(n: Double): String =
        (if (n >= 0) "+" else "−") + "£" + String.format(Locale.UK, "%.2f", abs(n))

    fun money2(n: Double?): String =
        if (n == null || !n.isFinite()) "" else String.format(Locale.UK, "%.2f", n)
}
