package com.icyreimu.flipnizzy.core

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Report.kt must build the same GitHub links as the desktop's shared/runtime/report.js. */
class ReportParityTest {

    private val golden: JSONObject by lazy {
        val file = generateSequence(File("").absoluteFile) { it.parentFile }
            .map { File(it, "shared/tests/report-golden.json") }
            .firstOrNull { it.exists() }
            ?: error("Couldn't find shared/tests/report-golden.json")
        JSONObject(file.readText())
    }

    private fun strings(a: JSONArray) = (0 until a.length()).map { a.getString(it) }

    @Test
    fun linksAndTextMatchTheDesktop() {
        val cases = golden.getJSONArray("cases")
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val r = c.getJSONObject("report")
            val draft = Report.Draft(
                type = r.getString("type"),
                app = r.getString("app"),
                version = r.getString("version"),
                device = r.getString("device"),
                what = r.getString("what"),
                steps = r.getString("steps"),
                games = strings(r.getJSONArray("games")),
                log = strings(r.getJSONArray("log")),
                screenshot = r.getBoolean("screenshot"),
            )
            assertEquals("case $i title", c.getString("title"), Report.title(draft))
            val link = Report.issueUrl(draft)
            assertEquals("case $i url", c.getString("url"), link.url)
            assertEquals("case $i log lines", c.getInt("logLines"), link.logLines)
            assertTrue(link.url.length <= Report.MAX_URL)
            assertEquals("case $i text", c.getString("text"), Report.text(draft))
        }
    }
}
