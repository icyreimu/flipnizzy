package com.icyreimu.flipnizzy

import android.app.Application
import com.icyreimu.flipnizzy.core.Platforms
import com.icyreimu.flipnizzy.data.HistoryStore
import com.icyreimu.flipnizzy.data.SettingsStore
import com.icyreimu.flipnizzy.net.GeminiClient
import com.icyreimu.flipnizzy.scrape.WebScraper
import com.icyreimu.flipnizzy.update.Updater
import okhttp3.OkHttpClient
import java.util.concurrent.TimeUnit

class FlipnizzyApp : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }
}

/** App-wide singletons. Lives as long as the process, so lookups survive screen changes. */
class AppContainer(app: Application) {
    init {
        Platforms.load(asset(app, "platforms.json"))
    }

    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(90, TimeUnit.SECONDS)
        .callTimeout(120, TimeUnit.SECONDS)
        .build()
    val settings = SettingsStore(app)
    val history = HistoryStore(app)
    val gemini = GeminiClient(http, asset(app, "gemini/prompt.txt").trim(), asset(app, "gemini/response-schema.json"))
    val logs = LogBook()
    val scraper = WebScraper(app) { level, text -> logs.add(level, text) }
    val updater = Updater(app, http)
}

/** Reads one of the shared files (shared/runtime is packaged as the app's assets). */
fun asset(app: Application, path: String): String = app.assets.open(path).bufferedReader().use { it.readText() }
