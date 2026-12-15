package com.icyreimu.flipnizzy.core

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

/**
 * The desktop app does its price maths in shared/runtime/pricing.js; this app does it in Kotlin.
 * Both must give the same answers, so this checks Pricing.kt against the answers recorded from the
 * JavaScript (shared/tests/pricing-golden.json). If you change one, change the other and regenerate.
 */
class PricingParityTest {

    private val golden: JSONObject by lazy {
        val file = generateSequence(File("").absoluteFile) { it.parentFile }
            .map { File(it, "shared/tests/pricing-golden.json") }
            .firstOrNull { it.exists() }
            ?: error("Couldn't find shared/tests/pricing-golden.json above ${File("").absolutePath}")
        JSONObject(file.readText())
    }

    private fun JSONObject.optDoubleOrNull(key: String): Double? = if (isNull(key)) null else getDouble(key)

    private fun settings(o: JSONObject) = Settings(
        ebayCount = o.getInt("ebayCount"),
        ebayStat = o.getString("ebayStat"),
        ebayIncludePostage = o.getBoolean("ebayIncludePostage"),
        ebayFeePct = o.getDouble("ebayFeePct"),
        ebayPostageCost = o.getDouble("ebayPostageCost"),
    )

    private fun sales(arr: JSONArray) = (0 until arr.length()).map { i ->
        val s = arr.getJSONObject(i)
        Sale(price = s.getDouble("price"), postage = s.optDoubleOrNull("postage"), range = false, date = "", link = "", title = "", bestOffer = false)
    }

    private fun bundle(arr: JSONArray) = (0 until arr.length()).map { i ->
        val g = arr.getJSONObject(i)
        val cex = g.optJSONObject("cex")?.let { CexResult("Game", "", it.getDouble("cash"), it.getDouble("voucher"), 0.0, "", "", "api") }
        val ebay = g.optJSONArray("sales")?.let { EbayResult("", sales(it), 0, 0) }
        GameItem(
            id = "g$i",
            title = "Game $i",
            console = "",
            condition = Condition.BOXED,
            confidence = 1.0,
            cex = Part.Ok(cex),
            ebay = if (g.isNull("sales")) Part.Failed("no lookup") else Part.Ok(ebay),
        )
    }

    private fun close(expected: Double?, actual: Double?, what: String) {
        if (expected == null || actual == null) return assertEquals(what, expected, actual)
        assertEquals(what, expected, actual, 1e-9)
    }

    @Test
    fun totalsStatsAndVerdictsMatchTheDesktop() {
        val allSettings = golden.getJSONArray("settings")
        val bundles = golden.getJSONArray("bundles")
        val cases = golden.getJSONArray("cases")
        for (c in 0 until cases.length()) {
            val case = cases.getJSONObject(c)
            val s = settings(allSettings.getJSONObject(case.getInt("settings")))
            val items = bundle(bundles.getJSONArray(case.getInt("bundle")))
            val label = "settings ${case.getInt("settings")}, bundle ${case.getInt("bundle")}"

            val stats = case.getJSONArray("stats")
            items.forEachIndexed { i, item ->
                val want = stats.optJSONObject(i)
                val got = Pricing.ebayStats(item, s)
                if (want == null) {
                    assertEquals("$label game $i stats", null, got)
                } else {
                    assertEquals("$label game $i used", want.getInt("used"), got!!.sales.size)
                    close(want.optDoubleOrNull("median"), got.median, "$label game $i median")
                    close(want.optDoubleOrNull("mean"), got.mean, "$label game $i mean")
                    close(want.optDoubleOrNull("value"), got.value, "$label game $i value")
                }
            }

            val t = Pricing.totals(items, s)
            val wt = case.getJSONObject("totals")
            assertEquals("$label n", wt.getInt("n"), t.n)
            close(wt.getDouble("cash"), t.cash, "$label cash")
            close(wt.getDouble("voucher"), t.voucher, "$label voucher")
            close(wt.getDouble("ebay"), t.ebay, "$label ebay")
            close(wt.getDouble("ebayNet"), t.ebayNet, "$label ebayNet")
            assertEquals("$label ebayCount", wt.getInt("ebayCount"), t.ebayCount)

            val verdicts = case.getJSONArray("verdicts")
            for (v in 0 until verdicts.length()) {
                val w = verdicts.getJSONObject(v)
                val cost = w.optDoubleOrNull("cost")
                val target = w.getDouble("target")
                val got = Pricing.verdict(t, cost, target)
                val tag = "$label cost $cost target $target"
                assertEquals("$tag route", w.getString("route"), got.route)
                close(w.getDouble("value"), got.value, "$tag value")
                close(w.getDouble("maxOffer"), got.maxOffer, "$tag maxOffer")
                close(w.optDoubleOrNull("profit"), got.profit, "$tag profit")
                assertEquals("$tag pct", if (w.isNull("pct")) null else w.getInt("pct"), got.pct)
                assertEquals("$tag kind", if (w.isNull("kind")) null else w.getString("kind"), got.kind?.name?.lowercase())
            }
        }
    }

    @Test
    fun moneyFormatsMatchTheDesktop() {
        val gbp = golden.getJSONArray("gbp")
        for (i in 0 until gbp.length()) {
            val pair = gbp.getJSONArray(i)
            val n = if (pair.isNull(0)) null else pair.getDouble(0)
            assertEquals("gbp($n)", pair.getString(1), Pricing.gbp(n))
        }
        val signed = golden.getJSONArray("signed")
        for (i in 0 until signed.length()) {
            val pair = signed.getJSONArray(i)
            assertEquals("signed(${pair.getDouble(0)})", pair.getString(1), Pricing.signed(pair.getDouble(0)))
        }
    }
}
