package com.icyreimu.flipnizzy.data

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.edit
import com.icyreimu.flipnizzy.core.Settings
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Settings in SharedPreferences; the Gemini key is encrypted with a key that never leaves the Android Keystore. */
class SettingsStore(context: Context) {

    private val prefs: SharedPreferences = context.getSharedPreferences("settings", Context.MODE_PRIVATE)

    private val _settings = MutableStateFlow(read())
    val settings: StateFlow<Settings> = _settings.asStateFlow()

    private val _apiKey = MutableStateFlow(readKey())
    val apiKey: StateFlow<String> = _apiKey.asStateFlow()

    fun update(transform: (Settings) -> Settings): Settings {
        val next = transform(_settings.value).sanitized()
        write(next)
        _settings.value = next
        return next
    }

    fun setApiKey(key: String) {
        val k = key.trim()
        prefs.edit {
            remove("apiKeyEnc")
            remove("apiKeyPlain")
            if (k.isNotEmpty()) {
                val enc = runCatching { KeyCrypto.encrypt(k) }.getOrNull()
                if (enc != null) putString("apiKeyEnc", enc) else putString("apiKeyPlain", k) // no keystore (rare)
            }
        }
        _apiKey.value = k
    }

    private fun readKey(): String {
        val enc = prefs.getString("apiKeyEnc", null)
        if (enc != null) return runCatching { KeyCrypto.decrypt(enc) }.getOrDefault("") // couldn't decrypt — you'll be asked again
        return prefs.getString("apiKeyPlain", null).orEmpty()
    }

    private fun read(): Settings {
        val d = Settings()
        fun s(k: String, v: String) = prefs.getString(k, v) ?: v
        fun b(k: String, v: Boolean) = prefs.getBoolean(k, v)
        fun i(k: String, v: Int) = prefs.getInt(k, v)
        fun f(k: String, v: Double) = prefs.getFloat(k, v.toFloat()).toDouble()
        return Settings(
            model = s("model", d.model),
            imageDetail = s("imageDetail", d.imageDetail),
            theme = s("theme", d.theme),
            dynamicColor = b("dynamicColor", d.dynamicColor),
            newScanMode = s("newScanMode", d.newScanMode),
            autoFillPrice = b("autoFillPrice", d.autoFillPrice),
            saveHistory = b("saveHistory", d.saveHistory),
            haptics = b("haptics", d.haptics),
            listSort = s("listSort", d.listSort),
            concurrency = i("concurrency", d.concurrency),
            cacheMinutes = i("cacheMinutes", d.cacheMinutes),
            sourceOrder = s("sourceOrder", d.sourceOrder),
            useEbay = b("useEbay", d.useEbay),
            useCex = b("useCex", d.useCex),
            useVinted = b("useVinted", d.useVinted),
            ebayCount = i("ebayCount", d.ebayCount),
            ebayStat = s("ebayStat", d.ebayStat),
            ebayUkOnly = b("ebayUkOnly", d.ebayUkOnly),
            ebayUsedOnly = b("ebayUsedOnly", d.ebayUsedOnly),
            ebayCategoryOnly = b("ebayCategoryOnly", d.ebayCategoryOnly),
            ebayExcludeBundles = b("ebayExcludeBundles", d.ebayExcludeBundles),
            ebayExcludeMulti = b("ebayExcludeMulti", d.ebayExcludeMulti),
            ebayIncludePostage = b("ebayIncludePostage", d.ebayIncludePostage),
            ebayFeePct = f("ebayFeePct", d.ebayFeePct),
            ebayPostageCost = f("ebayPostageCost", d.ebayPostageCost),
            targetProfit = f("targetProfit", d.targetProfit),
            autoUpdate = b("autoUpdate", d.autoUpdate),
        ).sanitized()
    }

    private fun write(x: Settings) = prefs.edit {
        putString("model", x.model)
        putString("imageDetail", x.imageDetail)
        putString("theme", x.theme)
        putBoolean("dynamicColor", x.dynamicColor)
        putString("newScanMode", x.newScanMode)
        putBoolean("autoFillPrice", x.autoFillPrice)
        putBoolean("saveHistory", x.saveHistory)
        putBoolean("haptics", x.haptics)
        putString("listSort", x.listSort)
        putInt("concurrency", x.concurrency)
        putInt("cacheMinutes", x.cacheMinutes)
        putString("sourceOrder", x.sourceOrder)
        putBoolean("useEbay", x.useEbay)
        putBoolean("useCex", x.useCex)
        putBoolean("useVinted", x.useVinted)
        putInt("ebayCount", x.ebayCount)
        putString("ebayStat", x.ebayStat)
        putBoolean("ebayUkOnly", x.ebayUkOnly)
        putBoolean("ebayUsedOnly", x.ebayUsedOnly)
        putBoolean("ebayCategoryOnly", x.ebayCategoryOnly)
        putBoolean("ebayExcludeBundles", x.ebayExcludeBundles)
        putBoolean("ebayExcludeMulti", x.ebayExcludeMulti)
        putBoolean("ebayIncludePostage", x.ebayIncludePostage)
        putFloat("ebayFeePct", x.ebayFeePct.toFloat())
        putFloat("ebayPostageCost", x.ebayPostageCost.toFloat())
        remove("ebayFastMode") // removed in 3.0.3
        putFloat("targetProfit", x.targetProfit.toFloat())
        remove("desktopSite") // removed in 3.0.3
        putBoolean("autoUpdate", x.autoUpdate)
    }
}

private object KeyCrypto {
    private const val ALIAS = "flipnizzy_gemini_key"
    private const val TRANSFORM = "AES/GCM/NoPadding"

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return gen.generateKey()
    }

    fun encrypt(plain: String): String {
        val c = Cipher.getInstance(TRANSFORM)
        c.init(Cipher.ENCRYPT_MODE, key())
        return Base64.encodeToString(c.iv + c.doFinal(plain.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP)
    }

    fun decrypt(enc: String): String {
        val all = Base64.decode(enc, Base64.NO_WRAP)
        val c = Cipher.getInstance(TRANSFORM)
        c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, all, 0, 12))
        return String(c.doFinal(all, 12, all.size - 12), Charsets.UTF_8)
    }
}
