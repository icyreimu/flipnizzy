@file:OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class, ExperimentalLayoutApi::class)

package com.icyreimu.flipnizzy.ui.settings

import com.icyreimu.flipnizzy.BuildConfig
import com.icyreimu.flipnizzy.core.quietly
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import android.content.Intent
import android.os.Build
import android.webkit.CookieManager
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.DragHandle
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.LinearWavyProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MediumFlexibleTopAppBar
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.SuggestionChip
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.icyreimu.flipnizzy.core.PartKind
import com.icyreimu.flipnizzy.core.Settings
import com.icyreimu.flipnizzy.ui.MainViewModel
import com.icyreimu.flipnizzy.update.Updater
import com.icyreimu.flipnizzy.ui.common.SectionLabel
import com.icyreimu.flipnizzy.ui.theme.Flip
import java.util.Locale

@Composable
fun SettingsScreen(vm: MainViewModel, section: String, onBack: () -> Unit, onReport: (type: String) -> Unit) {
    val s by vm.settings.collectAsStateWithLifecycle()
    val apiKey by vm.apiKey.collectAsStateWithLifecycle()
    val models by vm.models.collectAsStateWithLifecycle()
    val update by vm.update.collectAsStateWithLifecycle()
    val uri = LocalUriHandler.current
    val context = LocalContext.current
    val scrollBehavior = TopAppBarDefaults.exitUntilCollapsedScrollBehavior()
    fun set(f: (Settings) -> Settings) = vm.updateSettings(f)
    var filtersOpen by rememberSaveable { mutableStateOf(false) }
    var advancedOpen by rememberSaveable { mutableStateOf(false) }

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            MediumFlexibleTopAppBar(
                title = { Text("Settings") },
                subtitle = { Text("Flipnizzy for Android") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, "Back") } },
                scrollBehavior = scrollBehavior,
            )
        },
    ) { padding ->
        LazyColumn(contentPadding = PaddingValues(top = padding.calculateTopPadding(), bottom = 48.dp)) {
            // ── AI ──
            item { SectionLabel("AI") }
            item {
                ApiKeyCard(
                    apiKey = apiKey,
                    highlight = apiKey.isBlank() || section == "ai",
                    onSave = vm::setApiKey,
                    onGetKey = { quietly { uri.openUri("https://aistudio.google.com/apikey") } },
                )
            }
            item {
                ChoiceRow(
                    title = "Image detail",
                    subtitle = "Low is the quickest and cheapest, and works well for most photos. For busy photos with lots of small spines, like a full shelf or a big pile, Medium or High is less likely to miss a game or misread a title.",
                    options = listOf("low" to "Low", "medium" to "Medium", "high" to "High"),
                    selected = s.imageDetail,
                    onSelect = { v -> set { it.copy(imageDetail = v) } },
                )
            }

            // ── Price sources ──
            item { SectionLabel("Price sources") }
            item {
                SourceList(
                    settings = s,
                    onOrder = { order -> set { it.copy(sourceOrder = order.joinToString(",") { kind -> kind.id }) } },
                    onUse = { kind, on -> set { it.use(kind, on) } },
                )
            }

            // ── Scanning ──
            item { SectionLabel("Scanning") }
            item {
                ChoiceRow(
                    title = "New photo",
                    subtitle = "Replace starts a fresh bundle; Add puts the games into the current one.",
                    options = listOf("replace" to "Replace", "append" to "Add"),
                    selected = s.newScanMode,
                    onSelect = { v -> set { it.copy(newScanMode = v) } },
                )
            }
            item { ToggleRow("Fill in the bundle price", "Reads the asking price from a listing.", s.autoFillPrice) { v -> set { it.copy(autoFillPrice = v) } } }
            item { ToggleRow("Keep scan history", null, s.saveHistory) { v -> set { it.copy(saveHistory = v) } } }
            item { ToggleRow("Haptics", null, s.haptics) { v -> set { it.copy(haptics = v) } } }

            // ── Profit ──
            item { SectionLabel("Profit") }
            item { NumberRow("Target profit (£)", "A \"Good flip\" beats this. Also sets the max offer.", s.targetProfit) { v -> set { it.copy(targetProfit = v) } } }
            item { NumberRow("Your selling fees (%)", "Taken off eBay prices.", s.ebayFeePct) { v -> set { it.copy(ebayFeePct = v) } } }
            item { NumberRow("Your postage per game (£)", "Taken off eBay prices.", s.ebayPostageCost) { v -> set { it.copy(ebayPostageCost = v) } } }

            // ── eBay ──
            item { SectionLabel("eBay sold prices") }
            item { NumberRow("Sales to use", "Recent sold listings shown and averaged (1–10).", s.ebayCount.toDouble(), decimals = false) { v -> set { it.copy(ebayCount = v.toInt()) } } }
            item {
                ChoiceRow(
                    title = "Price figure",
                    subtitle = "Median ignores one-off weird sales; average doesn't.",
                    options = listOf("median" to "Median", "mean" to "Average"),
                    selected = s.ebayStat,
                    onSelect = { v -> set { it.copy(ebayStat = v) } },
                )
            }
            item {
                val on = listOf(s.ebayUkOnly, s.ebayUsedOnly, s.ebayCategoryOnly, s.ebayExcludeBundles, s.ebayExcludeMulti, s.ebayIncludePostage).count { it }
                ExpandRow("Filters", "$on of 6 on", filtersOpen) { filtersOpen = !filtersOpen }
            }
            if (filtersOpen) {
                item { ToggleRow("UK sellers only", null, s.ebayUkOnly) { v -> set { it.copy(ebayUkOnly = v) } } }
                item { ToggleRow("Used condition only", null, s.ebayUsedOnly) { v -> set { it.copy(ebayUsedOnly = v) } } }
                item { ToggleRow("Video Games category only", "Leaves out guides, empty cases and accessories.", s.ebayCategoryOnly) { v -> set { it.copy(ebayCategoryOnly = v) } } }
                item { ToggleRow("Ignore bundles & job lots", null, s.ebayExcludeBundles) { v -> set { it.copy(ebayExcludeBundles = v) } } }
                item {
                    ToggleRow(
                        "Ignore \"choose your game\" listings",
                        "Multi-game listings where the buyer picks a title, and price ranges like £2 to £25.",
                        s.ebayExcludeMulti,
                    ) { v -> set { it.copy(ebayExcludeMulti = v) } }
                }
                item { ToggleRow("Add buyer postage to sold prices", null, s.ebayIncludePostage) { v -> set { it.copy(ebayIncludePostage = v) } } }
            }

            // ── Lookups ──
            item { SectionLabel("Lookups") }
            item {
                Column(Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
                    Text(
                        "eBay only shows sold prices when you're signed in, so sign in once. If a site asks for a human check, tap Solve on that game.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(12.dp))
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (s.useEbay) Button(onClick = { vm.openBrowser("https://signin.ebay.co.uk/") }) { Text("Sign in to eBay") }
                        if (s.useCex) FilledTonalButton(onClick = { vm.openBrowser("https://uk.webuy.com/") }) { Text("Open CeX") }
                        if (s.useVinted) FilledTonalButton(onClick = { vm.openBrowser("https://www.vinted.co.uk/") }) { Text("Open Vinted") }
                    }
                }
            }

            // ── Appearance ──
            item { SectionLabel("Appearance") }
            item {
                ChoiceRow(
                    title = "Theme",
                    subtitle = null,
                    options = listOf("system" to "System", "dark" to "Dark", "light" to "Light"),
                    selected = s.theme,
                    onSelect = { v -> set { it.copy(theme = v) } },
                )
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                item { ToggleRow("Wallpaper colours", "Material You instead of Flipnizzy violet.", s.dynamicColor) { v -> set { it.copy(dynamicColor = v) } } }
            }

            // ── Updates ──
            item { SectionLabel("Updates") }
            item { UpdateCard(update, onCheck = vm::checkForUpdate, onInstall = vm::installUpdate, onOpenReleases = { quietly { uri.openUri(Updater.RELEASES_URL) } }) }
            if (update.supported) {
                item { ToggleRow("Check for updates automatically", "When the app opens.", s.autoUpdate) { v -> set { it.copy(autoUpdate = v) } } }
            }

            // ── Advanced ──
            item { SectionLabel("Advanced") }
            item { ExpandRow(if (advancedOpen) "Hide advanced settings" else "Show advanced settings", "Gemini model, lookup speed, price cache, sign-outs", advancedOpen) { advancedOpen = !advancedOpen } }
            if (advancedOpen) {
                item {
                    ModelField(
                        model = s.model,
                        loading = models.loading,
                        error = models.error,
                        options = models.list,
                        onModel = { m -> set { it.copy(model = m) } },
                        onLoad = vm::loadModels,
                    )
                }
                item { NumberRow("Games looked up at once", "Higher is faster but more likely to trigger bot checks (1–4).", s.concurrency.toDouble(), decimals = false) { v -> set { it.copy(concurrency = v.toInt()) } } }
                item { NumberRow("Reuse prices for (minutes)", "Rescanning the same game within this time is instant. 0 = off.", s.cacheMinutes.toDouble(), decimals = false) { v -> set { it.copy(cacheMinutes = v.toInt()) } } }
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
                        OutlinedButton(onClick = { vm.clearCache() }) { Text("Clear price cache") }
                        OutlinedButton(onClick = {
                            CookieManager.getInstance().removeAllCookies(null)
                            CookieManager.getInstance().flush()
                        }) { Text("Sign out everywhere") }
                    }
                }
            }

            // ── Help & about ──
            item { SectionLabel("Help & about") }
            item {
                LinkRow("Report a problem", "Send what happened, a screenshot and the activity log. It opens on GitHub ready to submit.") { onReport("bug") }
            }
            item { LinkRow("Suggest something", "Ideas are welcome too.") { onReport("idea") } }
            item { WindowsCard() }
            item {
                val version = BuildConfig.VERSION_NAME
                ListItem(
                    supportingContent = { Text("Made by @icyreimu") },
                    trailingContent = {
                        TextButton(onClick = { quietly { uri.openUri("https://github.com/icyreimu/flipnizzy") } }) { Text("GitHub") }
                    },
                    colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                ) { Text("Flipnizzy $version") }
            }
        }
    }
}

@Composable
private fun ApiKeyCard(apiKey: String, highlight: Boolean, onSave: (String) -> Unit, onGetKey: () -> Unit) {
    var text by remember { mutableStateOf("") }
    var reveal by remember { mutableStateOf(false) }
    Card(
        shape = RoundedCornerShape(28.dp),
        colors = CardDefaults.cardColors(
            containerColor = if (highlight) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceContainer,
        ),
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 4.dp),
    ) {
        Column(Modifier.padding(18.dp)) {
            if (apiKey.isBlank()) {
                Text("Welcome to Flipnizzy!", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Text("Paste a free Gemini API key to get started.", style = MaterialTheme.typography.bodyMedium)
                TextButton(onClick = onGetKey, contentPadding = PaddingValues(0.dp)) { Text("Get a key from Google AI Studio →") }
            } else {
                Text("Gemini API key", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                Text(
                    "Saved (…${apiKey.takeLast(4)}) and encrypted on this phone.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(
                value = text,
                onValueChange = { text = it },
                label = { Text(if (apiKey.isBlank()) "API key" else "Replace key") },
                singleLine = true,
                visualTransformation = if (reveal) VisualTransformation.None else PasswordVisualTransformation(),
                trailingIcon = {
                    IconButton(onClick = { reveal = !reveal }) {
                        Icon(if (reveal) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility, "Show or hide")
                    }
                },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(10.dp))
            Button(
                onClick = {
                    onSave(text)
                    text = ""
                },
                enabled = text.isNotBlank(),
            ) { Text("Save key") }
        }
    }
}

@Composable
private fun ModelField(
    model: String,
    loading: Boolean,
    error: String?,
    options: List<Pair<String, String>>,
    onModel: (String) -> Unit,
    onLoad: () -> Unit,
) {
    var text by remember { mutableStateOf(model) }
    LaunchedEffect(model) { if (text.trim() != model) text = model }
    Column(Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = text,
                onValueChange = {
                    text = it
                    if (it.isNotBlank()) onModel(it.trim())
                },
                label = { Text("Model") },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.weight(1f),
            )
            Spacer(Modifier.width(8.dp))
            if (loading) LoadingIndicator() else FilledTonalButton(onClick = onLoad) { Text("Load list") }
        }
        Text(
            error ?: "${Settings.DEFAULT_MODEL} is fast and cheap.",
            style = MaterialTheme.typography.bodySmall,
            color = if (error != null) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 4.dp),
        )
        if (options.isNotEmpty()) {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(top = 6.dp)) {
                items(options) { (id, _) ->
                    SuggestionChip(onClick = {
                        text = id
                        onModel(id)
                    }, label = { Text(id) })
                }
            }
        }
    }
}

/** Current version, what's new, and one button that does the next step (check → install). */
@Composable
private fun UpdateCard(u: Updater.State, onCheck: () -> Unit, onInstall: () -> Unit, onOpenReleases: () -> Unit) {
    Card(
        shape = RoundedCornerShape(28.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerHigh),
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 6.dp),
    ) {
        Column(Modifier.padding(20.dp)) {
            val headline = when {
                !u.supported -> "Updates are off in this build"
                u.status == "checking" -> "Checking GitHub…"
                u.status == "available" -> "Flipnizzy ${u.latest} is available"
                u.status == "downloading" -> "Downloading ${u.latest}… ${u.progress}%"
                u.status == "ready" -> "Flipnizzy ${u.latest} is ready to install"
                u.status == "none" -> "You're up to date"
                u.status == "error" -> "Couldn't check for updates"
                else -> "Flipnizzy ${u.current}"
            }
            Text(headline, style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(4.dp))
            val detail = when {
                !u.supported -> "Debug builds don't update themselves. Install the APK from the GitHub releases page instead."
                u.status == "error" -> u.error
                u.status == "none" -> "Version ${u.current} is the latest."
                else -> "You have version ${u.current}."
            }
            Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (u.status == "downloading") {
                Spacer(Modifier.height(12.dp))
                LinearWavyProgressIndicator(progress = { u.progress / 100f }, modifier = Modifier.fillMaxWidth())
            }
            if (u.notes.isNotBlank() && (u.status == "available" || u.status == "ready" || u.status == "downloading")) {
                Spacer(Modifier.height(12.dp))
                Text("What's new", style = MaterialTheme.typography.labelLarge)
                Text(
                    u.notes.lineSequence().map { it.trim().removePrefix("#").trim() }.filter { it.isNotEmpty() }.take(8).joinToString("\n"),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Spacer(Modifier.height(16.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                when {
                    !u.supported -> FilledTonalButton(onClick = onOpenReleases) { Text("Open releases") }
                    u.status == "available" || u.status == "ready" -> Button(onClick = onInstall) { Text(if (u.status == "ready") "Install" else "Download & install") }
                    else -> FilledTonalButton(onClick = onCheck, enabled = !u.busy) { Text("Check now") }
                }
                if (u.supported) TextButton(onClick = onOpenReleases) { Text("All releases") }
            }
        }
    }
}

/** A tappable settings row that goes somewhere. */
@Composable
private fun LinkRow(title: String, subtitle: String, onClick: () -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 24.dp, vertical = 14.dp),
    ) {
        Text(title, style = MaterialTheme.typography.bodyLarge)
        Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** "Flipnizzy is on Windows too": send yourself the link, or open it. */
@Composable
private fun WindowsCard() {
    val context = LocalContext.current
    val uri = LocalUriHandler.current
    Card(
        shape = RoundedCornerShape(28.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer),
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 6.dp),
    ) {
        Column(Modifier.padding(20.dp)) {
            Text("Flipnizzy for Windows", style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(4.dp))
            Text(
                "Copy a screenshot of any listing and it prices the games by itself. Free, and it updates itself like this app.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSecondaryContainer,
            )
            Spacer(Modifier.height(16.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = {
                    val send = Intent(Intent.ACTION_SEND)
                        .setType("text/plain")
                        .putExtra(Intent.EXTRA_SUBJECT, "Flipnizzy for Windows")
                        .putExtra(Intent.EXTRA_TEXT, "Flipnizzy for Windows: ${Updater.RELEASES_URL}/latest")
                    context.startActivity(Intent.createChooser(send, "Send the link to your PC"))
                }) { Text("Send link to my PC") }
                TextButton(onClick = { quietly { uri.openUri("${Updater.RELEASES_URL}/latest") } }) { Text("Open") }
            }
        }
    }
}

/** eBay, CeX and Vinted: switch each on or off, and drag them into the order you want to see them. */
@Composable
private fun SourceList(settings: Settings, onOrder: (List<PartKind>) -> Unit, onUse: (PartKind, Boolean) -> Unit) {
    var order by remember { mutableStateOf(settings.allSources) }
    var dragging by remember { mutableStateOf<PartKind?>(null) }
    var offset by remember { mutableFloatStateOf(0f) } // how far the dragged row is from its place
    val heights = remember { mutableMapOf<PartKind, Int>() }
    val saveOrder by rememberUpdatedState(onOrder)
    LaunchedEffect(settings.sourceOrder) { if (dragging == null) order = settings.allSources }

    fun move(kind: PartKind, by: Int): Boolean {
        val from = order.indexOf(kind)
        if (from + by !in order.indices) return false
        order = order.toMutableList().apply { add(from + by, removeAt(from)) }
        return true
    }

    fun drag(kind: PartKind, dy: Float) {
        offset += dy
        // Once it's past the middle of its neighbour, swap places and carry on from there.
        val by = if (offset > 0) 1 else -1
        val near = order.getOrNull(order.indexOf(kind) + by)?.let { heights[it] } ?: return
        if (offset * by > near / 2f && move(kind, by)) offset -= near * by
    }

    fun drop() {
        dragging = null
        offset = 0f
        saveOrder(order)
    }

    Column(Modifier.padding(horizontal = 16.dp)) {
        Text(
            "Switch each one on or off, and drag them into the order you want to see them.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 4.dp, vertical = 4.dp),
        )
        for (kind in order) key(kind) {
            val held = dragging == kind
            Surface(
                shape = RoundedCornerShape(20.dp),
                color = if (held) MaterialTheme.colorScheme.surfaceContainerHighest else MaterialTheme.colorScheme.surfaceContainer,
                shadowElevation = if (held) 6.dp else 0.dp,
                modifier = Modifier
                    .zIndex(if (held) 1f else 0f)
                    .graphicsLayer { translationY = if (dragging == kind) offset else 0f }
                    .onSizeChanged { heights[kind] = it.height }
                    .padding(vertical = 4.dp)
                    .fillMaxWidth()
                    .semantics {
                        customActions = listOf(
                            CustomAccessibilityAction("Move up") { move(kind, -1).also { if (it) saveOrder(order) } },
                            CustomAccessibilityAction("Move down") { move(kind, 1).also { if (it) saveOrder(order) } },
                        )
                    },
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(end = 16.dp)) {
                    Icon(
                        Icons.Rounded.DragHandle,
                        "Drag to move ${kind.label}",
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier
                            .pointerInput(kind) {
                                detectVerticalDragGestures(
                                    onDragStart = {
                                        dragging = kind
                                        offset = 0f
                                    },
                                    onDragEnd = { drop() },
                                    onDragCancel = { drop() },
                                ) { change, dy ->
                                    change.consume()
                                    drag(kind, dy)
                                }
                            }
                            .padding(16.dp)
                            .size(24.dp),
                    )
                    Column(
                        Modifier
                            .weight(1f)
                            .padding(vertical = 12.dp),
                    ) {
                        Text(kind.label, style = MaterialTheme.typography.titleMedium, color = Flip.colors.source(kind), fontWeight = FontWeight.Bold)
                        Text(
                            when (kind) {
                                PartKind.EBAY -> "What it recently sold for."
                                PartKind.CEX -> "Trade-in cash and voucher prices."
                                PartKind.VINTED -> "What sellers are asking now. Vinted doesn't show sold prices, so it isn't used for the max offer."
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Spacer(Modifier.width(12.dp))
                    // The last one that's on can't be switched off.
                    Switch(
                        checked = settings.uses(kind),
                        onCheckedChange = { onUse(kind, it) },
                        enabled = !settings.uses(kind) || settings.sources.size > 1,
                    )
                }
            }
        }
    }
}

/** A row that shows or hides the settings under it. */
@Composable
private fun ExpandRow(title: String, summary: String, open: Boolean, onToggle: () -> Unit) {
    ListItem(
        supportingContent = { Text(summary) },
        trailingContent = { Icon(if (open) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore, if (open) "Hide" else "Show") },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        modifier = Modifier
            .clickable(onClick = onToggle)
            .padding(horizontal = 4.dp),
    ) { Text(title) }
}

@Composable
private fun ToggleRow(title: String, subtitle: String?, checked: Boolean, onChange: (Boolean) -> Unit) {
    ListItem(
        supportingContent = if (subtitle != null) {
            { Text(subtitle) }
        } else {
            null
        },
        trailingContent = { Switch(checked = checked, onCheckedChange = onChange) },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        modifier = Modifier.padding(horizontal = 4.dp),
    ) { Text(title) }
}

@Composable
private fun ChoiceRow(title: String, subtitle: String?, options: List<Pair<String, String>>, selected: String, onSelect: (String) -> Unit) {
    Column(Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
        Text(title, style = MaterialTheme.typography.bodyLarge)
        if (subtitle != null) Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(8.dp))
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
            options.forEachIndexed { i, (value, label) ->
                SegmentedButton(
                    selected = selected == value,
                    onClick = { onSelect(value) },
                    shape = SegmentedButtonDefaults.itemShape(i, options.size),
                ) { Text(label) }
            }
        }
    }
    HorizontalDivider(Modifier.padding(horizontal = 20.dp, vertical = 4.dp), color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.4f))
}

@Composable
private fun NumberRow(title: String, subtitle: String?, value: Double, decimals: Boolean = true, onCommit: (Double) -> Unit) {
    fun fmt(v: Double) = if (decimals) String.format(Locale.UK, "%.2f", v).trimEnd('0').trimEnd('.') else v.toInt().toString()
    var text by remember { mutableStateOf(fmt(value)) }
    LaunchedEffect(value) { if (text.toDoubleOrNull() != value) text = fmt(value) }
    ListItem(
        supportingContent = if (subtitle != null) {
            { Text(subtitle) }
        } else {
            null
        },
        trailingContent = {
            OutlinedTextField(
                value = text,
                onValueChange = {
                    text = it
                    it.replace(",", ".").toDoubleOrNull()?.let(onCommit)
                },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = if (decimals) KeyboardType.Decimal else KeyboardType.Number),
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.width(96.dp),
            )
        },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        modifier = Modifier.padding(horizontal = 4.dp),
    ) { Text(title) }
}
