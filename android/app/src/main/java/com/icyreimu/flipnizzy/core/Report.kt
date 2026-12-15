package com.icyreimu.flipnizzy.core

import java.net.URLEncoder

/**
 * Bug reports. A copy of shared/runtime/report.js (the desktop's), checked by ReportParityTest: both
 * apps must build the same GitHub link for the same report. Change both together.
 */
object Report {
    const val NEW_ISSUE = "https://github.com/icyreimu/flipnizzy/issues/new"
    const val MAX_URL = 7600
    private const val MAX_LOG_LINES = 80

    data class Type(val id: String, val label: String)

    val TYPES = listOf(
        Type("bug", "Something broke"),
        Type("price", "Wrong price or game"),
        Type("idea", "Idea"),
        Type("other", "Other"),
    )

    data class Draft(
        val type: String = "bug",
        val app: String = "Android",
        val version: String = "",
        val device: String = "",
        val what: String = "",
        val steps: String = "",
        val games: List<String> = emptyList(),
        val log: List<String> = emptyList(),
        val screenshot: Boolean = false,
    )

    data class Link(val url: String, val logLines: Int)

    private val WS = Regex("""\s+""")
    private val NEWLINE = Regex("""\r?\n""")

    private fun typeLabel(id: String) = (TYPES.firstOrNull { it.id == id } ?: TYPES[0]).label

    fun title(r: Draft): String {
        val first = r.what.trim().split(NEWLINE)[0].replace(WS, " ")
        val head = "[${r.app}] ${typeLabel(r.type)}"
        val room = 100 - head.length - 2
        if (first.isEmpty()) return head
        return "$head: " + if (first.length > room) first.take(room - 1).trimEnd() + "…" else first
    }

    private fun whatField(r: Draft): String = listOfNotNull(
        r.what.trim().ifEmpty { null },
        r.steps.trim().ifEmpty { null }?.let { "Steps:\n$it" },
        if (r.screenshot) "(Screenshot to follow.)" else null,
    ).joinToString("\n\n")

    private fun detailsField(r: Draft, logLines: List<String>): String {
        val lines = mutableListOf("Flipnizzy ${r.version} · ${r.app}")
        if (r.device.isNotEmpty()) lines += r.device
        if (r.games.isNotEmpty()) {
            lines += listOf("", "Games in this scan:")
            lines += r.games.map { "- $it" }
        }
        if (logLines.isNotEmpty()) {
            lines += listOf("", "Activity log:")
            lines += logLines
        }
        return lines.joinToString("\n")
    }

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8") // the Charset overload needs Android 13

    private fun link(r: Draft, logLines: List<String>): String = NEW_ISSUE + "?" + listOf(
        "template" to "bug.yml",
        "title" to title(r),
        "version" to r.version,
        "what" to whatField(r),
        "details" to detailsField(r, logLines),
    ).joinToString("&") { (k, v) -> "$k=${enc(v)}" }

    /** The GitHub link for a report, dropping the oldest log lines until it's short enough. */
    fun issueUrl(r: Draft): Link {
        var log = r.log.takeLast(MAX_LOG_LINES)
        var url = link(r, log)
        while (url.length > MAX_URL && log.isNotEmpty()) {
            log = log.drop(maxOf(1, (log.size + 3) / 4))
            url = link(r, log)
        }
        if (url.length > MAX_URL) {
            val cut = r.copy(what = r.what.take(2500) + "…", steps = r.steps.take(1000), games = r.games.take(20))
            url = link(cut, emptyList())
        }
        return Link(url, log.size)
    }

    /** The whole report as text, for sharing. */
    fun text(r: Draft): String = "${title(r)}\n\n${whatField(r)}\n\n${detailsField(r, r.log.takeLast(MAX_LOG_LINES))}\n"
}
