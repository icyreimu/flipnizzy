package com.icyreimu.flipnizzy.core

import org.json.JSONObject

/**
 * Console names and short codes. The list itself lives in shared/runtime/platforms.json, which the
 * desktop app reads too, so a new console only has to be added once. [load] runs at app start.
 */
object Platforms {

    class Platform(val id: String, val pattern: Regex, val name: String, val short: String)

    /** Order matters: more specific platforms come first in the JSON. */
    @Volatile var ALL: List<Platform> = emptyList()
        private set

    val NAMES: List<String> get() = ALL.map { it.name }

    private val WS = Regex("""\s+""")

    fun load(json: String) {
        val arr = JSONObject(json).getJSONArray("platforms")
        ALL = (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            Platform(o.getString("id"), Regex(o.getString("pattern"), RegexOption.IGNORE_CASE), o.getString("name"), o.getString("short"))
        }
    }

    fun id(text: String?): String {
        val s = text.orEmpty()
        if (s.isBlank()) return ""
        return ALL.firstOrNull { it.pattern.containsMatchIn(s) }?.id ?: ""
    }

    /** "ps4" / "Sony PS4" / "playstation 4" → "PlayStation 4"; unknown names are kept as typed. */
    fun canonical(text: String?): String {
        val s = text.orEmpty().replace(WS, " ").trim()
        val id = id(s)
        return ALL.firstOrNull { it.id == id }?.name ?: s
    }

    fun short(name: String?): String {
        val p = name.orEmpty()
        ALL.firstOrNull { it.name == p }?.let { return it.short }
        val initials = p.split(WS).mapNotNull { it.firstOrNull() }.joinToString("").take(4).uppercase()
        return initials.ifEmpty { "?" }
    }
}
