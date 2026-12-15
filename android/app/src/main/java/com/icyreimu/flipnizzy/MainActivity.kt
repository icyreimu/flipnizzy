package com.icyreimu.flipnizzy

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.CookieManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.lifecycle.lifecycleScope
import com.icyreimu.flipnizzy.ui.AppRoot
import com.icyreimu.flipnizzy.ui.Images
import com.icyreimu.flipnizzy.ui.MainViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {

    private val vm: MainViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent { AppRoot(vm) }
        if (savedInstanceState == null) handleShare(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleShare(intent)
    }

    override fun onStop() {
        super.onStop()
        CookieManager.getInstance().flush() // keep the eBay login / Cloudflare clearance
    }

    /** "Share → Flipnizzy" from Vinted, eBay, Facebook or the gallery. */
    private fun handleShare(intent: Intent?) {
        if (intent == null || intent.action != Intent.ACTION_SEND || intent.type?.startsWith("image/") != true) return
        val uri: Uri = (
            if (Build.VERSION.SDK_INT >= 33) {
                intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(Intent.EXTRA_STREAM)
            }
            ) ?: return
        lifecycleScope.launch {
            val bmp = withContext(Dispatchers.IO) { runCatching { Images.decode(contentResolver, uri) }.getOrNull() }
            if (bmp != null) vm.scanBitmap(bmp, "shared image")
        }
    }
}
