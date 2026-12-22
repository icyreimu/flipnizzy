package com.icyreimu.flipnizzy.data

import android.content.Context
import com.icyreimu.flipnizzy.core.CexResult
import com.icyreimu.flipnizzy.core.Condition
import com.icyreimu.flipnizzy.core.EbayResult
import com.icyreimu.flipnizzy.core.GameItem
import com.icyreimu.flipnizzy.core.Part
import com.icyreimu.flipnizzy.core.Sale
import com.icyreimu.flipnizzy.core.VintedListing
import com.icyreimu.flipnizzy.core.VintedResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

data class HistoryEntry(
    val id: String,
    val savedAt: Long,
    val thumb: String?, // base64 JPEG
    val notes: String,
    val cost: Double?,
    val items: List<GameItem>,
)

/** Last 60 priced bundles, kept in history.json. Port of src/history.js. */
class HistoryStore(context: Context) {

    private val file = File(context.filesDir, "history.json")
    private val mutex = Mutex()
    private var entries: MutableList<HistoryEntry>? = null

    suspend fun list(): List<HistoryEntry> = mutex.withLock { load().toList() }

    suspend fun save(entry: HistoryEntry): List<HistoryEntry> = mutex.withLock {
        val all = load()
        all.removeAll { it.id == entry.id }
        all.add(0, entry.copy(savedAt = System.currentTimeMillis()))
        while (all.size > MAX_ENTRIES) all.removeAt(all.lastIndex)
        flush(all)
        all.toList()
    }

    suspend fun remove(id: String): List<HistoryEntry> = mutex.withLock {
        val all = load()
        all.removeAll { it.id == id }
        flush(all)
        all.toList()
    }

    suspend fun clear(): List<HistoryEntry> = mutex.withLock {
        val all = load()
        all.clear()
        flush(all)
        emptyList()
    }

    private suspend fun load(): MutableList<HistoryEntry> {
        entries?.let { return it }
        val loaded = withContext(Dispatchers.IO) {
            runCatching {
                val arr = JSONArray(file.readText())
                (0 until arr.length()).mapNotNull { runCatching { Codec.entry(arr.getJSONObject(it)) }.getOrNull() }
            }.getOrDefault(emptyList())
        }
        return loaded.toMutableList().also { entries = it }
    }

    private suspend fun flush(all: List<HistoryEntry>) = withContext(Dispatchers.IO) {
        runCatching {
            val arr = JSONArray()
            all.forEach { arr.put(Codec.entry(it)) }
            val tmp = File(file.path + ".tmp")
            tmp.writeText(arr.toString())
            if (!tmp.renameTo(file)) {
                file.delete()
                tmp.renameTo(file)
            }
        }
    }

    companion object {
        const val MAX_ENTRIES = 60
    }
}

/** JSON for history entries. Unfinished lookups are saved as "Not finished" errors, like the desktop app. */
object Codec {
    fun entry(e: HistoryEntry): JSONObject = JSONObject()
        .put("id", e.id)
        .put("savedAt", e.savedAt)
        .put("thumb", e.thumb ?: JSONObject.NULL)
        .put("notes", e.notes)
        .put("cost", e.cost ?: JSONObject.NULL)
        .put("items", JSONArray().apply { e.items.forEach { put(item(it)) } })

    fun entry(o: JSONObject): HistoryEntry {
        val arr = o.optJSONArray("items") ?: JSONArray()
        return HistoryEntry(
            id = o.getString("id"),
            savedAt = o.optLong("savedAt"),
            thumb = o.optStringOrNull("thumb"),
            notes = o.optString("notes"),
            cost = o.optDoubleOrNull("cost"),
            items = (0 until arr.length()).map { item(arr.getJSONObject(it)) },
        )
    }

    private fun item(it: GameItem): JSONObject = JSONObject()
        .put("id", it.id)
        .put("title", it.title)
        .put("console", it.console)
        .put("condition", it.condition.name)
        .put("confidence", it.confidence)
        .put("included", it.included)
        .put("cex", part(it.cex) { c -> cex(c) })
        .put("ebay", part(it.ebay) { e -> ebay(e) })
        .put("vinted", part(it.vinted) { v -> vinted(v) })

    private fun item(o: JSONObject): GameItem = GameItem(
        id = o.getString("id"),
        title = o.optString("title"),
        console = o.optString("console"),
        condition = Condition.parse(o.optString("condition")),
        confidence = o.optDouble("confidence", 1.0),
        included = o.optBoolean("included", true),
        cex = part(o.optJSONObject("cex")) { cex(it) },
        ebay = part(o.optJSONObject("ebay")) { ebay(it) },
        vinted = part(o.optJSONObject("vinted")) { vinted(it) },
    )

    private fun <T> part(p: Part<T>, enc: (T) -> JSONObject): JSONObject = when (p) {
        is Part.Ok -> JSONObject().put("status", "ok").put("data", p.data?.let(enc) ?: JSONObject.NULL)
        is Part.Failed -> JSONObject().put("status", "error").put("error", p.error)
        Part.Loading -> JSONObject().put("status", "error").put("error", "Not finished")
        Part.Off -> JSONObject().put("status", "off")
    }

    private fun <T> part(o: JSONObject?, dec: (JSONObject) -> T): Part<T> {
        if (o == null) return Part.Off // saved before this source existed
        return when (o.optString("status")) {
            "ok" -> {
                val data: JSONObject? = o.optJSONObject("data")
                Part.Ok(if (data != null) dec(data) else null)
            }
            "off" -> Part.Off
            "error" -> Part.Failed(o.optString("error", "Not finished"))
            else -> Part.Failed("Not finished")
        }
    }

    private fun cex(c: CexResult) = JSONObject()
        .put("name", c.name).put("platform", c.platform).put("cash", c.cash).put("voucher", c.voucher)
        .put("sell", c.sell).put("image", c.image).put("url", c.url).put("via", c.via)

    private fun cex(o: JSONObject) = CexResult(
        o.optString("name"), o.optString("platform"), o.optDouble("cash", 0.0), o.optDouble("voucher", 0.0),
        o.optDouble("sell", 0.0), o.optString("image"), o.optString("url"), o.optString("via"),
    )

    private fun ebay(e: EbayResult) = JSONObject()
        .put("url", e.url).put("skipped", e.skipped).put("multi", e.multi)
        .put(
            "sales",
            JSONArray().apply {
                e.sales.forEach { s ->
                    put(
                        JSONObject().put("price", s.price).put("postage", s.postage ?: JSONObject.NULL).put("range", s.range)
                            .put("date", s.date).put("link", s.link).put("title", s.title).put("bestOffer", s.bestOffer),
                    )
                }
            },
        )

    private fun ebay(o: JSONObject): EbayResult {
        val arr = o.optJSONArray("sales") ?: JSONArray()
        val sales = (0 until arr.length()).map { i ->
            val s = arr.getJSONObject(i)
            Sale(
                s.optDouble("price", 0.0), s.optDoubleOrNull("postage"), s.optBoolean("range"), s.optString("date"),
                s.optString("link"), s.optString("title"), s.optBoolean("bestOffer"),
            )
        }
        return EbayResult(o.optString("url"), sales, o.optInt("skipped"), o.optInt("multi"))
    }

    private fun vinted(v: VintedResult) = JSONObject()
        .put("url", v.url).put("skipped", v.skipped)
        .put(
            "listings",
            JSONArray().apply {
                v.listings.forEach { l ->
                    put(JSONObject().put("price", l.price).put("title", l.title).put("condition", l.condition).put("link", l.link))
                }
            },
        )

    private fun vinted(o: JSONObject): VintedResult {
        val arr = o.optJSONArray("listings") ?: JSONArray()
        val listings = (0 until arr.length()).map { i ->
            val l = arr.getJSONObject(i)
            VintedListing(l.optDouble("price", 0.0), l.optString("title"), l.optString("condition"), l.optString("link"))
        }
        return VintedResult(o.optString("url"), listings, o.optInt("skipped"))
    }

    private fun JSONObject.optStringOrNull(k: String): String? = if (isNull(k)) null else optString(k).takeIf { it.isNotEmpty() }
    private fun JSONObject.optDoubleOrNull(k: String): Double? = if (isNull(k)) null else optDouble(k).takeIf { it.isFinite() }
}
