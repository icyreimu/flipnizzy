@file:OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)

package com.icyreimu.flipnizzy.ui.browser

import kotlinx.coroutines.delay
import androidx.compose.runtime.LaunchedEffect
import android.graphics.Bitmap
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearWavyProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.viewinterop.AndroidView
import com.icyreimu.flipnizzy.ui.MainViewModel

/**
 * In-app browser for logging in to eBay and solving bot checks. It shares cookies with the
 * hidden scraper, so once you're through here, lookups work again (desktop: "Show browser").
 */
@Composable
fun BrowserScreen(vm: MainViewModel, startUrl: String, watch: Boolean, onClose: (cleared: Boolean) -> Unit) {
    val context = LocalContext.current
    var title by remember { mutableStateOf(Uri.parse(startUrl).host.orEmpty()) }
    var progress by remember { mutableIntStateOf(0) }

    val web = remember {
        WebView(context).apply {
            vm.scraper.configureFor(this, startUrl)
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                    vm.scraper.upgradeToHttps(view, request)

                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                    vm.scraper.upgradeToHttps(view, request)
                }

                override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                    title = Uri.parse(url.orEmpty()).host.orEmpty()
                }

                override fun onPageFinished(view: WebView, url: String?) {
                    CookieManager.getInstance().flush()
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onProgressChanged(view: WebView, newProgress: Int) {
                    progress = newProgress
                }
            }
            loadUrl(startUrl)
        }
    }
    DisposableEffect(web) {
        onDispose {
            CookieManager.getInstance().flush()
            web.stopLoading()
            web.destroy()
        }
    }

    // Watching a bot check: it usually passes by itself once it's on screen. When the page is clear
    // twice in a row, close and let the lookups retry.
    var stillChecking by remember { mutableStateOf(false) }
    if (watch) {
        LaunchedEffect(web) {
            delay(1_500)
            var clear = 0
            var seconds = 0
            while (true) {
                val state = vm.scraper.pageCheck(web)
                clear = if (state == "clear") clear + 1 else 0
                if (clear >= 2) {
                    onClose(true)
                    break
                }
                seconds++
                if (seconds == 20) stillChecking = true
                delay(1_000)
            }
        }
    }

    BackHandler {
        if (web.canGoBack()) web.goBack() else onClose(false)
    }

    Surface(Modifier.fillMaxSize()) {
        Scaffold(
            topBar = {
                TopAppBar(
                    title = {
                        Column {
                            Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(
                                when {
                                    !watch -> "Done here? Close it and lookups retry by themselves"
                                    stillChecking -> "Still checking — tick the box if you see one"
                                    else -> "Checking you're not a bot… this usually takes a few seconds"
                                },
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    },
                    navigationIcon = { IconButton(onClick = { onClose(false) }) { Icon(Icons.Rounded.Close, "Close") } },
                    actions = { IconButton(onClick = { web.reload() }) { Icon(Icons.Rounded.Refresh, "Reload") } },
                )
            },
        ) { padding ->
            Box(
                Modifier
                    .fillMaxSize()
                    .padding(padding),
            ) {
                AndroidView(factory = { web }, modifier = Modifier.fillMaxSize())
                if (progress in 1..99) {
                    LinearWavyProgressIndicator(progress = { progress / 100f }, modifier = Modifier.fillMaxWidth())
                }
            }
        }
    }
}
