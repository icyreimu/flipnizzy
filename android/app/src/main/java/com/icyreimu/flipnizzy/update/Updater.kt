package com.icyreimu.flipnizzy.update

import android.app.Application
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import com.icyreimu.flipnizzy.BuildConfig
import com.icyreimu.flipnizzy.net.await
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.security.MessageDigest

/**
 * Updates from GitHub releases — the same releases the desktop app updates from. Each release has the
 * signed APK attached (Flipnizzy-x.y.z.apk); this downloads it, checks its SHA-256 against the one
 * GitHub lists, and hands it to Android's installer. Only release builds signed with the release key
 * update themselves (a debug build can't install over a release-signed one anyway).
 */
class Updater(private val app: Application, private val http: OkHttpClient) {

    data class State(
        /** False on debug builds and builds signed with the debug key. */
        val supported: Boolean = BuildConfig.UPDATES,
        val current: String = BuildConfig.VERSION_NAME,
        /** idle | checking | none | available | downloading | ready | error */
        val status: String = "idle",
        val latest: String = "",
        val notes: String = "",
        val progress: Int = 0,
        val error: String = "",
        val checkedAt: Long = 0,
    ) {
        val busy get() = status == "checking" || status == "downloading"
    }

    private class Asset(val url: String, val name: String, val size: Long, val sha256: String?)

    private val _state = MutableStateFlow(State())
    val state: StateFlow<State> = _state.asStateFlow()

    private val lock = Mutex()
    private var asset: Asset? = null
    private val dir get() = File(app.cacheDir, "updates")

    /** Looks for a newer release. Quiet unless something is found or it fails. */
    suspend fun check(): State = lock.withLock {
        if (!_state.value.supported) return@withLock _state.value
        _state.update { it.copy(status = "checking", error = "") }
        try {
            val req = Request.Builder()
                .url("https://api.github.com/repos/$OWNER/$REPO/releases/latest")
                .header("Accept", "application/vnd.github+json")
                .header("User-Agent", "Flipnizzy/${BuildConfig.VERSION_NAME} (Android)")
                .build()
            val (code, body) = http.newCall(req).await()
            if (code == 404) throw IOException("No releases published yet.")
            if (code !in 200..299) throw IOException("GitHub answered $code.")
            val json = JSONObject(body)
            val tag = json.optString("tag_name").removePrefix("v")
            val assets = json.optJSONArray("assets")
            val apk = (0 until (assets?.length() ?: 0))
                .map { assets!!.getJSONObject(it) }
                .firstOrNull { it.optString("name").endsWith(".apk", ignoreCase = true) }
            val newer = isNewer(tag, BuildConfig.VERSION_NAME)
            asset = apk?.let {
                Asset(
                    url = it.getString("browser_download_url"),
                    name = it.getString("name"),
                    size = it.optLong("size"),
                    sha256 = it.optString("digest").takeIf { d -> d.startsWith("sha256:") }?.removePrefix("sha256:"),
                )
            }
            val ready = newer && asset != null && apkFile(tag).let { f -> f.exists() && f.length() == asset!!.size }
            _state.update {
                it.copy(
                    status = when {
                        !newer -> "none"
                        asset == null -> "error"
                        ready -> "ready"
                        else -> "available"
                    },
                    latest = tag,
                    notes = json.optString("body").trim(),
                    error = if (newer && asset == null) "Version $tag has no Android download yet — try again in a few minutes." else "",
                    checkedAt = System.currentTimeMillis(),
                    progress = if (ready) 100 else 0,
                )
            }
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            _state.update { it.copy(status = "error", error = e.message ?: "Couldn't check for updates.", checkedAt = System.currentTimeMillis()) }
        }
        _state.value
    }

    /** Downloads the APK found by [check] and verifies it. */
    suspend fun download(): Boolean = lock.withLock {
        val a = asset ?: return@withLock false
        val version = _state.value.latest
        val target = apkFile(version)
        if (target.exists() && target.length() == a.size) {
            _state.update { it.copy(status = "ready", progress = 100) }
            return@withLock true
        }
        _state.update { it.copy(status = "downloading", progress = 0, error = "") }
        try {
            withContext(Dispatchers.IO) {
                dir.deleteRecursively()
                dir.mkdirs()
                val part = File(dir, "${target.name}.part")
                val res = http.newCall(Request.Builder().url(a.url).build()).execute()
                res.use { r ->
                    if (!r.isSuccessful) throw IOException("Download failed (${r.code}).")
                    val body = r.body ?: throw IOException("Download was empty.")
                    val total = body.contentLength().takeIf { it > 0 } ?: a.size
                    val digest = MessageDigest.getInstance("SHA-256")
                    body.byteStream().use { input ->
                        part.outputStream().use { out ->
                            val buf = ByteArray(64 * 1024)
                            var done = 0L
                            var shown = -1
                            while (true) {
                                currentCoroutineContext().ensureActive()
                                val n = input.read(buf)
                                if (n < 0) break
                                out.write(buf, 0, n)
                                digest.update(buf, 0, n)
                                done += n
                                val pct = if (total > 0) (done * 100 / total).toInt().coerceIn(0, 100) else 0
                                if (pct != shown) {
                                    shown = pct
                                    _state.update { it.copy(progress = pct) }
                                }
                            }
                        }
                    }
                    val hex = digest.digest().joinToString("") { "%02x".format(it) }
                    if (a.sha256 != null && !hex.equals(a.sha256, ignoreCase = true)) {
                        part.delete()
                        throw IOException("The download didn't match GitHub's checksum — try again.")
                    }
                }
                if (!part.renameTo(target)) throw IOException("Couldn't save the update.")
            }
            _state.update { it.copy(status = "ready", progress = 100) }
            true
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) {
                _state.update { it.copy(status = "available", progress = 0) }
                throw e
            }
            _state.update { it.copy(status = "error", error = e.message ?: "Download failed.") }
            false
        }
    }

    /**
     * Opens Android's installer for the downloaded APK. The first time, Android asks you to allow
     * Flipnizzy to install apps; this opens that page instead and you tap Install again after.
     */
    fun install(context: Context): InstallResult {
        val file = apkFile(_state.value.latest)
        if (!file.exists()) return InstallResult.NOT_DOWNLOADED
        if (!context.packageManager.canRequestPackageInstalls()) {
            context.startActivity(
                Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
            return InstallResult.NEEDS_PERMISSION
        }
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.updates", file)
        context.startActivity(
            Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK),
        )
        return InstallResult.STARTED
    }

    enum class InstallResult { STARTED, NEEDS_PERMISSION, NOT_DOWNLOADED }

    /** Deletes a downloaded APK once it has been installed (we're now running that version or newer). */
    fun cleanUp() {
        if (dir.exists() && dir.listFiles()?.none { isNewer(it.name.removePrefix("Flipnizzy-").substringBefore(".apk"), BuildConfig.VERSION_NAME) } == true) {
            dir.deleteRecursively()
        }
    }

    private fun apkFile(version: String) = File(dir, "Flipnizzy-$version.apk")

    companion object {
        const val OWNER = "icyreimu"
        const val REPO = "flipnizzy"
        const val RELEASES_URL = "https://github.com/$OWNER/$REPO/releases"

        /** "3.0.10" > "3.0.9"; anything after a "-" (like "-beta") is ignored. */
        fun isNewer(candidate: String, current: String): Boolean {
            fun parts(v: String) = v.trim().removePrefix("v").substringBefore('-').split('.').map { it.toIntOrNull() ?: 0 }
            val a = parts(candidate)
            val b = parts(current)
            for (i in 0 until maxOf(a.size, b.size)) {
                val x = a.getOrElse(i) { 0 }
                val y = b.getOrElse(i) { 0 }
                if (x != y) return x > y
            }
            return false
        }
    }
}
