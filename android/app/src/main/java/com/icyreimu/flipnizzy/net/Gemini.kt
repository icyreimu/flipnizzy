package com.icyreimu.flipnizzy.net

import com.icyreimu.flipnizzy.core.quietly
import com.icyreimu.flipnizzy.core.Condition
import com.icyreimu.flipnizzy.core.Identified
import com.icyreimu.flipnizzy.core.Platforms
import com.icyreimu.flipnizzy.core.ScanResult
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.Base64
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.math.roundToLong
import kotlin.random.Random

class GeminiException(message: String, val code: Int = 0) : IOException(message)

/**
 * Gemini over plain REST. The prompt and response schema are shared with the desktop app
 * (shared/runtime/gemini), so improving one improves both.
 */
class GeminiClient(private val http: OkHttpClient, private val prompt: String, private val schemaJson: String) {

    private val base = "https://generativelanguage.googleapis.com/v1beta"
    private val json = "application/json; charset=utf-8".toMediaType()

    /**
     * [onRetry] runs before each automatic retry while Gemini is busy (attempt 2, 3, 4), so the
     * screen can say what's happening.
     */
    suspend fun identifyGames(apiKey: String, model: String, detail: String, jpeg: ByteArray, onRetry: (attempt: Int) -> Unit = {}): ScanResult {
        if (apiKey.isBlank()) throw GeminiException("No Gemini API key set. Add one in Settings → AI.")
        val b64 = Base64.getEncoder().encodeToString(jpeg)
        val config = JSONObject()
            .put("responseMimeType", "application/json")
            .put("responseSchema", schema())
        thinkingFor(model)?.let { config.put("thinkingConfig", it) }
        mediaResolutionFor(detail)?.let { config.put("mediaResolution", it) }
        if (Regex("""gemini-(1|2)\.""", RegexOption.IGNORE_CASE).containsMatchIn(model)) {
            config.put("temperature", 0) // Gemini 3+ is tuned for the default temperature
        }

        fun body(cfg: JSONObject) = JSONObject()
            .put(
                "contents",
                JSONArray().put(
                    JSONObject()
                        .put("role", "user")
                        .put(
                            "parts",
                            JSONArray()
                                .put(JSONObject().put("inlineData", JSONObject().put("mimeType", "image/jpeg").put("data", b64)))
                                .put(JSONObject().put("text", prompt)),
                        ),
                ),
            )
            .put("generationConfig", cfg)

        val url = "$base/models/${model.trim()}:generateContent"
        var res: JSONObject? = null
        for (attempt in 0..2) {
            try {
                res = postRetrying(url, apiKey, body(config), onRetry)
                break
            } catch (e: GeminiException) {
                val key = rejectedOption(config, e.message.orEmpty())
                if (key == null || attempt == 2) throw e
                config.remove(key) // that model doesn't accept this setting — retry without it
            }
        }
        return parseAnswer(res!!)
    }

    /** The Settings → AI "Image detail" choice. High sends nothing, so Gemini uses its own default (what older versions did). */
    internal fun mediaResolutionFor(detail: String): String? = when (detail) {
        "medium" -> "MEDIA_RESOLUTION_MEDIUM"
        "low" -> "MEDIA_RESOLUTION_LOW"
        else -> null
    }

    /** The optional setting a model complained about, if the error names one we sent. */
    internal fun rejectedOption(config: JSONObject, error: String): String? {
        val e = error.lowercase()
        return listOf("thinkingConfig" to "thinking", "mediaResolution" to "resolution")
            .firstOrNull { (key, word) -> config.has(key) && word in e }
            ?.first
    }

    suspend fun listModels(apiKey: String): List<Pair<String, String>> {
        val out = mutableListOf<Pair<String, String>>()
        var pageToken = ""
        repeat(5) {
            val url = "$base/models?pageSize=100" + if (pageToken.isNotEmpty()) "&pageToken=$pageToken" else ""
            val res = send(Request.Builder().url(url).header("x-goog-api-key", apiKey).get().build())
            val models = res.optJSONArray("models") ?: JSONArray()
            for (i in 0 until models.length()) {
                val m = models.getJSONObject(i)
                val id = m.optString("name").removePrefix("models/")
                val actions = m.optJSONArray("supportedGenerationMethods")
                val actionList = (0 until (actions?.length() ?: 0)).map { actions!!.optString(it) }
                if (!id.startsWith("gemini", ignoreCase = true)) continue
                if (actionList.isNotEmpty() && "generateContent" !in actionList) continue
                if (Regex("embed|tts|image|audio|live|native|robotics|computer-use", RegexOption.IGNORE_CASE).containsMatchIn(id)) continue
                out.add(Pair(id, m.optString("displayName").ifEmpty { id }))
            }
            pageToken = res.optString("nextPageToken")
            if (pageToken.isEmpty()) return out.sortedWith(compareByDescending(NaturalOrder) { it.first })
        }
        return out.sortedWith(compareByDescending(NaturalOrder) { it.first })
    }

    private fun parseAnswer(res: JSONObject): ScanResult {
        val cand = res.optJSONArray("candidates")?.optJSONObject(0)
        val parts = cand?.optJSONObject("content")?.optJSONArray("parts")
        val text = buildString {
            for (i in 0 until (parts?.length() ?: 0)) {
                val p = parts!!.getJSONObject(i)
                if (p.optBoolean("thought")) continue
                append(p.optString("text"))
            }
        }.trim()
        if (text.isEmpty()) {
            val reason = res.optJSONObject("promptFeedback")?.optString("blockReason").orEmpty()
            throw GeminiException("Gemini returned an empty answer (the image may have been blocked${if (reason.isNotEmpty()) ": $reason" else ""}).")
        }
        val parsed = try {
            JSONObject(text.replace(Regex("""^```(?:json)?\s*|\s*```$"""), ""))
        } catch (_: Exception) {
            throw GeminiException("Gemini's answer wasn't valid JSON.")
        }

        val arr = parsed.optJSONArray("games") ?: JSONArray()
        val games = (0 until arr.length()).mapNotNull { i ->
            val g = arr.optJSONObject(i) ?: return@mapNotNull null
            val title = g.optString("title").replace(Regex("""\s+"""), " ").trim()
            if (title.isEmpty() || title.equals("none", ignoreCase = true)) return@mapNotNull null
            val conf = g.optDouble("confidence", 0.8).let { if (it.isNaN()) 0.8 else it.coerceIn(0.0, 1.0) }
            Identified(title, Platforms.canonical(g.optString("console")), Condition.parse(g.optString("condition")), conf)
        }
        val price = parsed.optDouble("listingPrice", Double.NaN)
        val listingPrice = if (price.isFinite() && price > 0 && price < 100_000) (price * 100).roundToLong() / 100.0 else null
        return ScanResult(games, listingPrice, parsed.optString("notes").trim())
    }

    /**
     * Google sheds traffic with 500/502/503/504 ("high demand") when a model is busy; those usually work a
     * moment later, so they're retried up to three times. Quota (429) and key errors aren't retried.
     */
    private suspend fun postRetrying(url: String, apiKey: String, body: JSONObject, onRetry: (Int) -> Unit): JSONObject {
        var attempt = 1
        while (true) {
            try {
                return post(url, apiKey, body)
            } catch (e: GeminiException) {
                if (!isBusy(e) || attempt > BUSY_RETRY_DELAYS_MS.size) throw e
                delay(BUSY_RETRY_DELAYS_MS[attempt - 1] + Random.nextLong(400))
                attempt++
                onRetry(attempt)
            }
        }
    }

    private suspend fun post(url: String, apiKey: String, body: JSONObject): JSONObject =
        send(
            Request.Builder().url(url)
                .header("x-goog-api-key", apiKey)
                .post(body.toString().toRequestBody(json))
                .build(),
        )

    private suspend fun send(request: Request): JSONObject {
        val (code, text) = http.newCall(request).await()
        val obj = try {
            JSONObject(text.ifBlank { "{}" })
        } catch (_: Exception) {
            if (code !in 200..299) throw GeminiException("HTTP $code: ${text.take(160)}", code)
            throw GeminiException("Gemini's answer wasn't valid JSON.")
        }
        if (code !in 200..299) {
            val err = obj.optJSONObject("error")
            val msg = err?.optString("message").orEmpty().ifEmpty { text.take(160) }
            throw GeminiException("$code ${err?.optString("status").orEmpty()}: $msg".trim(), code)
        }
        return obj
    }

    private fun thinkingFor(model: String): JSONObject? {
        val m = model.lowercase()
        if (Regex("""gemini-([3-9]|\d{2})""").containsMatchIn(m)) {
            return JSONObject().put("thinkingLevel", if ("pro" in m) "LOW" else "MINIMAL")
        }
        if (Regex("""gemini-2\.5-flash""").containsMatchIn(m)) return JSONObject().put("thinkingBudget", 0)
        return null
    }

    private fun schema(): JSONObject = JSONObject(schemaJson)

    companion object {
        private val BUSY_RETRY_DELAYS_MS = longArrayOf(1_000, 2_500, 5_000)

        fun isBusy(e: Throwable): Boolean {
            if (e is GeminiException && e.code in setOf(500, 502, 503, 504)) return true
            return Regex("""unavailable|high demand|overloaded|deadline expired""", RegexOption.IGNORE_CASE).containsMatchIn(e.message.orEmpty())
        }

        fun friendlyError(e: Throwable): String {
            val msg = e.message ?: e.toString()
            val r = { p: String -> Regex(p, RegexOption.IGNORE_CASE).containsMatchIn(msg) }
            return when {
                isBusy(e) -> "Gemini is busy right now (that's Google's servers, not Flipnizzy). Tap Try again in a moment."
                r("""api key not valid|api_key_invalid|unauthenticated|permission_denied|\b401\b|\b403\b""") -> "Gemini rejected the API key — check it in Settings."
                r("""\b404\b|not found""") -> "That Gemini model isn't available — pick another in Settings."
                r("""\b429\b|quota|resource_exhausted|rate""") -> "Gemini rate limit or quota hit — wait a moment or switch model."
                e is java.net.UnknownHostException || e is java.net.SocketTimeoutException ||
                    r("""failed to connect|unable to resolve|timeout|timed out|network""") -> "Couldn't reach Gemini — check your internet connection."
                else -> msg.lineSequence().first().let { if (it.length > 160) it.take(160) + "…" else it }
            }
        }
    }
}

/** Sorts "gemini-3.10" after "gemini-3.9" like localeCompare(..., { numeric: true }). */
private object NaturalOrder : Comparator<String> {
    private val chunk = Regex("""\d+|\D+""")
    override fun compare(a: String, b: String): Int {
        val x = chunk.findAll(a).map { it.value }.toList()
        val y = chunk.findAll(b).map { it.value }.toList()
        for (i in 0 until minOf(x.size, y.size)) {
            val p = x[i]
            val q = y[i]
            val c = if (p[0].isDigit() && q[0].isDigit()) {
                p.toBigInteger().compareTo(q.toBigInteger()).takeIf { it != 0 } ?: p.length.compareTo(q.length)
            } else {
                p.compareTo(q, ignoreCase = true)
            }
            if (c != 0) return c
        }
        return x.size.compareTo(y.size)
    }
}

/** Runs an OkHttp call without blocking a thread; cancelling the coroutine cancels the request. */
suspend fun Call.await(): Pair<Int, String> = suspendCancellableCoroutine { cont ->
    cont.invokeOnCancellation { quietly { cancel() } }
    enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) {
            if (cont.isActive) cont.resumeWithException(e)
        }

        override fun onResponse(call: Call, response: Response) {
            val result = runCatching { response.use { it.code to it.body.string() } }
            result.fold({ if (cont.isActive) cont.resume(it) }, { if (cont.isActive) cont.resumeWithException(it) })
        }
    })
}
