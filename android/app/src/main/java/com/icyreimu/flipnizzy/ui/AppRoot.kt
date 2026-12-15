@file:OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)

package com.icyreimu.flipnizzy.ui

import android.view.ViewGroup
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.icyreimu.flipnizzy.ui.browser.BrowserScreen
import com.icyreimu.flipnizzy.ui.bundle.BundleScreen
import com.icyreimu.flipnizzy.ui.camera.CameraScreen
import com.icyreimu.flipnizzy.ui.history.HistoryScreen
import com.icyreimu.flipnizzy.ui.report.ReportScreen
import com.icyreimu.flipnizzy.ui.settings.SettingsScreen
import com.icyreimu.flipnizzy.ui.theme.FlipnizzyTheme

enum class Screen { CAMERA, BUNDLE, HISTORY, SETTINGS, REPORT }

@Composable
fun AppRoot(vm: MainViewModel) {
    val settings by vm.settings.collectAsStateWithLifecycle()
    FlipnizzyTheme(theme = settings.theme, dynamicColor = settings.dynamicColor) {
        // A tiny back stack: the camera is always at the bottom.
        val stack = remember { mutableStateListOf(Screen.CAMERA) }
        var settingsSection by rememberSaveable { mutableStateOf("") }
        var browserUrl by rememberSaveable { mutableStateOf<String?>(null) }
        var browserWatch by rememberSaveable { mutableStateOf(false) }
        var reportType by rememberSaveable { mutableStateOf("bug") }
        val snackbar = remember { SnackbarHostState() }

        fun go(screen: Screen) {
            if (stack.lastOrNull() == screen) return
            stack.remove(screen)
            stack.add(screen)
        }

        fun openReport(type: String) {
            reportType = type
            go(Screen.REPORT)
        }

        LaunchedEffect(vm) {
            vm.events.collect { e ->
                when (e) {
                    UiEvent.ShowBundle -> go(Screen.BUNDLE)
                    is UiEvent.OpenSettings -> {
                        settingsSection = e.section
                        go(Screen.SETTINGS)
                    }
                    is UiEvent.OpenBrowser -> {
                        browserWatch = e.watch
                        browserUrl = e.url
                    }
                    is UiEvent.Toast -> snackbar.showSnackbar(e.text)
                }
            }
        }

        BackHandler(enabled = browserUrl == null && stack.size > 1) { stack.removeAt(stack.lastIndex) }

        Box(Modifier.fillMaxSize()) {
            ScraperHost(vm)
            val motion = MaterialTheme.motionScheme
            Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.surface) {
                AnimatedContent(
                    targetState = stack.last(),
                    transitionSpec = {
                        (fadeIn(motion.defaultEffectsSpec()) + scaleIn(initialScale = 0.96f))
                            .togetherWith(fadeOut(motion.fastEffectsSpec()) + scaleOut(targetScale = 1.02f))
                    },
                    label = "screen",
                ) { screen ->
                    when (screen) {
                        Screen.CAMERA -> CameraScreen(
                            vm = vm,
                            onOpenBundle = { go(Screen.BUNDLE) },
                            onOpenHistory = { go(Screen.HISTORY) },
                            onOpenSettings = {
                                settingsSection = ""
                                go(Screen.SETTINGS)
                            },
                        )
                        Screen.BUNDLE -> BundleScreen(
                            vm = vm,
                            onBack = { stack.remove(Screen.BUNDLE) },
                            onScanMore = { stack.remove(Screen.BUNDLE) },
                            onOpenHistory = { go(Screen.HISTORY) },
                            onOpenSettings = {
                                settingsSection = ""
                                go(Screen.SETTINGS)
                            },
                            onReport = { openReport("bug") },
                        )
                        Screen.HISTORY -> HistoryScreen(vm = vm, onBack = { stack.remove(Screen.HISTORY) })
                        Screen.SETTINGS -> SettingsScreen(
                            vm = vm,
                            section = settingsSection,
                            onBack = { stack.remove(Screen.SETTINGS) },
                            onReport = ::openReport,
                        )
                        Screen.REPORT -> ReportScreen(vm = vm, initialType = reportType, onBack = { stack.remove(Screen.REPORT) })
                    }
                }
            }
            browserUrl?.let { url ->
                BrowserScreen(
                    vm = vm,
                    startUrl = url,
                    watch = browserWatch,
                    onClose = { cleared ->
                        browserUrl = null
                        vm.onBrowserClosed(cleared)
                    },
                )
            }
            SnackbarHost(
                snackbar,
                Modifier
                    .align(Alignment.BottomCenter)
                    .navigationBarsPadding()
                    .padding(bottom = 96.dp),
            )
        }
    }
}

/**
 * Puts the scraper's hidden WebViews into the window (invisible, behind everything) so they
 * render and run scripts like a normal browser tab would.
 */
@Composable
private fun ScraperHost(vm: MainViewModel) {
    Box(Modifier.size(0.dp)) {
        AndroidView(
            factory = {
                vm.scraper.host.also { (it.parent as? ViewGroup)?.removeView(it) }
            },
            modifier = Modifier
                .requiredSize(1.dp)
                .graphicsLayer { alpha = 0f },
        )
    }
}
