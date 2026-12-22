@file:OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class, ExperimentalLayoutApi::class)

package com.icyreimu.flipnizzy.ui.bundle

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.ReceiptLong
import androidx.compose.material.icons.automirrored.rounded.Sort
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.DeleteSweep
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ContainedLoadingIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.BottomAppBar
import androidx.compose.material3.BottomAppBarDefaults
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FloatingActionButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LargeFlexibleTopAppBar
import androidx.compose.material3.LinearWavyProgressIndicator
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.icyreimu.flipnizzy.core.Condition
import com.icyreimu.flipnizzy.core.PartKind
import com.icyreimu.flipnizzy.core.Pricing
import com.icyreimu.flipnizzy.core.Pricing.gbp
import com.icyreimu.flipnizzy.core.Pricing.signed
import com.icyreimu.flipnizzy.core.Settings
import com.icyreimu.flipnizzy.core.isFailed
import com.icyreimu.flipnizzy.core.isLoading
import com.icyreimu.flipnizzy.ui.MainViewModel
import com.icyreimu.flipnizzy.ui.Phase
import com.icyreimu.flipnizzy.ui.ScanInfo
import com.icyreimu.flipnizzy.ui.common.GameDialog
import com.icyreimu.flipnizzy.ui.theme.Cyan
import com.icyreimu.flipnizzy.ui.theme.Flip
import com.icyreimu.flipnizzy.ui.theme.Violet
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private val SORT_LABELS = linkedMapOf(
    "scan" to "Scan order",
    "value" to "Best value",
    "ebay" to "eBay price",
    "cash" to "CeX cash",
    "vinted" to "Vinted price",
    "name" to "Name",
)

@Composable
fun BundleScreen(
    vm: MainViewModel,
    onBack: () -> Unit,
    onScanMore: () -> Unit,
    onOpenHistory: () -> Unit,
    onOpenSettings: () -> Unit,
    onReport: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val settings by vm.settings.collectAsStateWithLifecycle()
    val items by vm.items.collectAsStateWithLifecycle()
    val scan by vm.scan.collectAsStateWithLifecycle()
    val cost by vm.cost.collectAsStateWithLifecycle()
    val costFromListing by vm.costFromListing.collectAsStateWithLifecycle()

    val included = items.filter { it.included }
    val totals = Pricing.totals(included, settings)
    val verdict = Pricing.verdict(totals, cost, settings.targetProfit)
    val sorted = Pricing.sorted(items, settings.listSort, settings)
    val sources = settings.sources
    val pendingParts = items.sumOf { item -> sources.count { item.part(it).isLoading } }
    val failed = items.count { item -> sources.any { item.part(it).isFailed } }
    // Only offer to sort by the prices you're looking up.
    val sorts = SORT_LABELS.filterKeys { key ->
        when (key) {
            "ebay" -> PartKind.EBAY in sources
            "cash" -> PartKind.CEX in sources
            "vinted" -> PartKind.VINTED in sources
            else -> true
        }
    }

    var sortOpen by remember { mutableStateOf(false) }
    var menuOpen by remember { mutableStateOf(false) }
    var showLog by remember { mutableStateOf(false) }
    var adding by remember { mutableStateOf(false) }
    var editingId by remember { mutableStateOf<String?>(null) }

    val csvLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/csv")) { uri: Uri? ->
        if (uri != null) {
            val content = vm.csv()
            scope.launch {
                val saved = withContext(Dispatchers.IO) {
                    runCatching { context.contentResolver.openOutputStream(uri)?.use { it.write(content.toByteArray(Charsets.UTF_8)) } != null }
                        .getOrDefault(false)
                }
                vm.toast(if (saved) "CSV saved" else "Couldn't save the CSV — try another folder")
            }
        }
    }
    fun exportCsv() = csvLauncher.launch("flipnizzy-" + SimpleDateFormat("yyyyMMdd-HHmm", Locale.UK).format(Date()) + ".csv")
    fun copySummary() {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText("Flipnizzy summary", vm.summaryText()))
    }
    fun shareSummary() {
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, vm.summaryText())
        context.startActivity(Intent.createChooser(send, "Share bundle"))
    }

    val scrollBehavior = TopAppBarDefaults.exitUntilCollapsedScrollBehavior()
    val bottomBehavior = BottomAppBarDefaults.exitAlwaysScrollBehavior()
    val subtitle = when {
        items.isEmpty() -> "Nothing scanned yet"
        verdict.value > 0 -> "${items.size} game${if (items.size == 1) "" else "s"} · worth up to ${gbp(verdict.value)}"
        pendingParts > 0 -> "Pricing ${items.size} game${if (items.size == 1) "" else "s"}…"
        else -> "${items.size} game${if (items.size == 1) "" else "s"}"
    }

    Scaffold(
        modifier = Modifier
            .nestedScroll(scrollBehavior.nestedScrollConnection)
            .nestedScroll(bottomBehavior.nestedScrollConnection),
        topBar = {
            LargeFlexibleTopAppBar(
                title = { Text("Bundle") },
                subtitle = { Text(subtitle) },
                navigationIcon = {
                    IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, "Back to camera") }
                },
                actions = {
                    Box {
                        IconButton(onClick = { sortOpen = true }) { Icon(Icons.AutoMirrored.Rounded.Sort, "Sort") }
                        DropdownMenu(expanded = sortOpen, onDismissRequest = { sortOpen = false }) {
                            sorts.forEach { (key, label) ->
                                DropdownMenuItem(
                                    text = {
                                        Text(
                                            label,
                                            fontWeight = if (settings.listSort == key) FontWeight.Bold else FontWeight.Normal,
                                            color = if (settings.listSort == key) MaterialTheme.colorScheme.primary else Color.Unspecified,
                                        )
                                    },
                                    onClick = {
                                        vm.updateSettings { it.copy(listSort = key) }
                                        sortOpen = false
                                    },
                                )
                            }
                        }
                    }
                    Box {
                        IconButton(onClick = { menuOpen = true }) { Icon(Icons.Rounded.MoreVert, "More") }
                        DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                            DropdownMenuItem(
                                text = { Text("Activity log") },
                                leadingIcon = { Icon(Icons.AutoMirrored.Rounded.ReceiptLong, null) },
                                onClick = { menuOpen = false; showLog = true },
                            )
                            DropdownMenuItem(
                                text = { Text("History") },
                                leadingIcon = { Icon(Icons.Rounded.History, null) },
                                onClick = { menuOpen = false; onOpenHistory() },
                            )
                            DropdownMenuItem(
                                text = { Text("Report a problem") },
                                leadingIcon = { Icon(Icons.Rounded.Flag, null) },
                                onClick = { menuOpen = false; onReport() },
                            )
                            DropdownMenuItem(
                                text = { Text("Settings") },
                                leadingIcon = { Icon(Icons.Rounded.Settings, null) },
                                onClick = { menuOpen = false; onOpenSettings() },
                            )
                            DropdownMenuItem(
                                text = { Text("Clear bundle") },
                                leadingIcon = { Icon(Icons.Rounded.DeleteSweep, null) },
                                enabled = items.isNotEmpty() || scan != null,
                                onClick = { menuOpen = false; vm.clearAll() },
                            )
                        }
                    }
                },
                scrollBehavior = scrollBehavior,
            )
        },
        // Everyday actions sit in a proper bottom bar (it slides away while you scroll the list),
        // with the camera — the main way to scan — as the bar's button.
        bottomBar = {
            BottomAppBar(
                actions = {
                    IconButton(onClick = { adding = true }) { Icon(Icons.Rounded.Add, "Add a game by name") }
                    IconButton(onClick = ::copySummary, enabled = items.isNotEmpty()) { Icon(Icons.Rounded.ContentCopy, "Copy summary") }
                    IconButton(onClick = ::shareSummary, enabled = items.isNotEmpty()) { Icon(Icons.Rounded.Share, "Share summary") }
                    IconButton(onClick = ::exportCsv, enabled = items.isNotEmpty()) { Icon(Icons.Rounded.Download, "Export CSV") }
                },
                floatingActionButton = {
                    ExtendedFloatingActionButton(
                        onClick = onScanMore,
                        icon = { Icon(Icons.Rounded.CameraAlt, null) },
                        text = { Text("Scan") },
                        containerColor = MaterialTheme.colorScheme.primary,
                        contentColor = MaterialTheme.colorScheme.onPrimary,
                        elevation = FloatingActionButtonDefaults.bottomAppBarFabElevation(),
                    )
                },
                scrollBehavior = bottomBehavior,
            )
        },
    ) { padding ->
        Box(
            Modifier
                .fillMaxSize()
                .padding(padding),
        ) {
            LazyColumn(
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.fillMaxSize(),
            ) {
                scan?.let { s ->
                    item(key = "scan") {
                        ScanHeader(
                            scan = s,
                            done = items.size * sources.size - pendingParts,
                            total = items.size * sources.size,
                            onRescan = vm::rescan,
                            onCancel = vm::cancelScans,
                        )
                    }
                }
                if (items.isNotEmpty()) {
                    item(key = "verdict") {
                        VerdictCard(
                            totals = totals,
                            verdict = verdict,
                            cost = cost,
                            costFromListing = costFromListing,
                            settings = settings,
                            onCostChange = vm::setCostText,
                        )
                    }
                    if (failed > 0 && pendingParts == 0) {
                        item(key = "retry") {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                                TextButton(onClick = vm::retryFailed) {
                                    Icon(Icons.Rounded.Refresh, null, Modifier.size(18.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text("Retry $failed failed")
                                }
                            }
                        }
                    }
                    items(sorted, key = { it.id }) { item ->
                        ItemCard(
                            item = item,
                            settings = settings,
                            onInclude = { vm.setIncluded(item.id, it) },
                            onRetry = { part -> vm.retry(item.id, part) },
                            onSolve = vm::openBrowser,
                            onEdit = { editingId = item.id },
                            onRemove = { vm.removeItem(item.id) },
                            modifier = Modifier.animateItem(),
                        )
                    }
                } else if (scan == null || scan?.phase == Phase.DONE) {
                    item(key = "empty") { EmptyBundle(onScan = onScanMore, onAdd = { adding = true }) }
                }
            }
        }
    }

    if (adding) {
        GameDialog(
            heading = "Add a game",
            confirmLabel = "Look up",
            initialTitle = "",
            initialConsole = "",
            initialCondition = Condition.BOXED,
            onDismiss = { adding = false },
            onConfirm = { t, c, cond ->
                vm.addManual(t, c, cond)
                adding = false
            },
        )
    }
    editingId?.let { id ->
        val item = items.firstOrNull { it.id == id }
        if (item == null) {
            editingId = null
        } else {
            GameDialog(
                heading = "Fix this game",
                confirmLabel = "Search again",
                initialTitle = item.title,
                initialConsole = item.console,
                initialCondition = item.condition,
                onDismiss = { editingId = null },
                onConfirm = { t, c, cond ->
                    vm.editItem(id, t, c, cond)
                    editingId = null
                },
            )
        }
    }
    if (showLog) LogSheet(vm, onDismiss = { showLog = false })
}

@Composable
private fun ScanHeader(scan: ScanInfo, done: Int, total: Int, onRescan: () -> Unit, onCancel: () -> Unit) {
    var zoom by remember { mutableStateOf(false) }
    Card(
        shape = RoundedCornerShape(28.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
        modifier = Modifier
            .fillMaxWidth()
            .animateContentSize(MaterialTheme.motionScheme.defaultSpatialSpec()),
    ) {
        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            val bmp = scan.preview
            if (bmp != null) {
                val image = remember(bmp) { bmp.asImageBitmap() }
                Image(
                    bitmap = image,
                    contentDescription = "Scanned picture",
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .size(84.dp)
                        .clip(MaterialShapes.Cookie6Sided.toShape())
                        .clickable { zoom = true },
                )
                Spacer(Modifier.width(14.dp))
            }
            Column(Modifier.weight(1f)) {
                val eyebrow = when (scan.phase) {
                    Phase.IDENTIFYING -> "Reading the games…"
                    Phase.PRICING -> "Pricing ${scan.found} game${if (scan.found == 1) "" else "s"}…"
                    Phase.DONE -> scan.seconds?.let { "Priced in ${String.format(Locale.UK, "%.1f", it)} s" } ?: "Last scan"
                    Phase.FAILED -> "Scan failed"
                }
                Text(
                    eyebrow,
                    style = MaterialTheme.typography.labelLarge,
                    color = if (scan.phase == Phase.FAILED) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary,
                )
                val body = scan.error ?: scan.notes.ifBlank {
                    if (scan.phase == Phase.IDENTIFYING) "Gemini is spotting every title, console and price." else ""
                }
                if (body.isNotEmpty()) {
                    Spacer(Modifier.height(2.dp))
                    Text(body, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (scan.phase == Phase.PRICING && total > 0) {
                    Spacer(Modifier.height(10.dp))
                    LinearWavyProgressIndicator(progress = { done.toFloat() / total }, modifier = Modifier.fillMaxWidth())
                }
                if (scan.phase == Phase.FAILED && scan.preview != null) {
                    TextButton(onClick = onRescan, contentPadding = PaddingValues(horizontal = 0.dp)) { Text("Try again") }
                }
                if (scan.phase == Phase.DONE && scan.found == 0) {
                    Text(
                        "No games spotted — try closer, with less glare.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            if (scan.phase == Phase.IDENTIFYING) {
                Spacer(Modifier.width(8.dp))
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    ContainedLoadingIndicator(modifier = Modifier.size(52.dp))
                    TextButton(onClick = onCancel) { Text("Cancel") }
                }
            }
        }
    }
    if (zoom && scan.preview != null) {
        Dialog(onDismissRequest = { zoom = false }) {
            val image = remember(scan.preview) { scan.preview.asImageBitmap() }
            Image(
                bitmap = image,
                contentDescription = "Scanned picture",
                contentScale = ContentScale.Fit,
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(24.dp))
                    .clickable { zoom = false },
            )
        }
    }
}

@Composable
private fun VerdictCard(
    totals: Pricing.Totals,
    verdict: Pricing.Verdict,
    cost: Double?,
    costFromListing: Boolean,
    settings: Settings,
    onCostChange: (String) -> Unit,
) {
    val flip = Flip.colors
    val accent = when (verdict.kind) {
        Pricing.Kind.GOOD -> flip.good
        Pricing.Kind.THIN -> flip.thin
        Pricing.Kind.BAD -> flip.bad
        null -> MaterialTheme.colorScheme.primary
    }
    val priced = verdict.value > 0
    Card(
        shape = RoundedCornerShape(32.dp),
        colors = CardDefaults.cardColors(
            containerColor = if (verdict.kind != null) accent.copy(alpha = 0.14f) else MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.55f),
        ),
        modifier = Modifier
            .fillMaxWidth()
            .animateContentSize(MaterialTheme.motionScheme.defaultSpatialSpec()),
    ) {
        Column(Modifier.padding(20.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier
                        .size(46.dp)
                        .clip(MaterialShapes.SoftBurst.toShape())
                        .background(accent),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        when (verdict.kind) {
                            Pricing.Kind.GOOD -> "✓"
                            Pricing.Kind.THIN -> "~"
                            Pricing.Kind.BAD -> "✕"
                            null -> "£"
                        },
                        color = Color.White,
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Black,
                    )
                }
                Spacer(Modifier.width(14.dp))
                Column(Modifier.weight(1f)) {
                    val asking = settings.sources == listOf(PartKind.VINTED) && totals.vinted > 0 // Vinted alone: no sales to go on
                    val headline = when {
                        asking -> "Asking ${gbp(totals.vinted)}"
                        !priced -> "Waiting for prices"
                        verdict.kind != null && verdict.profit != null -> "${verdict.kind.title} ${signed(verdict.profit)}"
                        else -> "Worth up to ${gbp(verdict.value)}"
                    }
                    Text(
                        headline,
                        style = MaterialTheme.typography.headlineSmall,
                        fontWeight = FontWeight.Black,
                        color = if (verdict.kind != null) accent else MaterialTheme.colorScheme.onSurface,
                    )
                    if (priced) {
                        val sub = buildString {
                            if (verdict.pct != null) append("${verdict.pct}% · ")
                            append("best via ${verdict.route}")
                            if (verdict.kind != null) append(" (${gbp(verdict.value)})")
                        }
                        Text(sub, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    } else if (asking) {
                        Text(
                            "On Vinted. Asking prices aren't sales, so there's no max offer.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }

            if (priced) {
                Spacer(Modifier.height(14.dp))
                Text(
                    "Max offer ${gbp(maxOf(0.0, verdict.maxOffer))}",
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    "Most you can pay and still make ${gbp(settings.targetProfit)} via ${verdict.route}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            Spacer(Modifier.height(16.dp))
            CostField(cost = cost, fromListing = costFromListing, onChange = onCostChange)

            Spacer(Modifier.height(16.dp))
            // eBay and Vinted have one figure each, CeX two. Four figures make a neater two by two.
            val figures = settings.sources.fold(0) { n, kind -> n + if (kind == PartKind.CEX) 2 else 1 }
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
                maxItemsInEachRow = if (figures == 4) 2 else 3,
                modifier = Modifier.fillMaxWidth(),
            ) {
                for (kind in settings.sources) when (kind) {
                    PartKind.EBAY -> {
                        val net = if (kotlin.math.abs(totals.ebayNet - totals.ebay) > 0.004) "${gbp(totals.ebayNet)} net" else null
                        val sub = listOfNotNull(net, cost?.let { signed(totals.ebayNet - it) }).joinToString(" · ").ifEmpty { null }
                        Total("eBay ${settings.statLabel}", gbp(totals.ebay), sub, flip.ebay, Modifier.weight(1f))
                    }
                    PartKind.CEX -> {
                        Total("CeX cash", gbp(totals.cash), cost?.let { signed(totals.cash - it) }, flip.cex, Modifier.weight(1f))
                        Total("CeX voucher", gbp(totals.voucher), cost?.let { signed(totals.voucher - it) }, flip.cex, Modifier.weight(1f))
                    }
                    PartKind.VINTED -> Total("Vinted asking", gbp(totals.vinted), "not sold prices", flip.vinted, Modifier.weight(1f))
                }
            }
        }
    }
}

@Composable
private fun Total(label: String, value: String, sub: String?, color: Color, modifier: Modifier = Modifier) {
    Column(modifier) {
        Text(label, style = MaterialTheme.typography.labelMedium, color = color, fontWeight = FontWeight.SemiBold)
        Text(value, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        if (sub != null) Text(sub, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun CostField(cost: Double?, fromListing: Boolean, onChange: (String) -> Unit) {
    fun fmt(v: Double?) = v?.let { String.format(Locale.UK, "%.2f", it) }.orEmpty()
    var text by remember { mutableStateOf(fmt(cost)) }
    // Follow outside changes (price read from the listing, history restore) without fighting your typing.
    LaunchedEffect(cost) {
        if (text.replace(",", "").trim().toDoubleOrNull() != cost) text = fmt(cost)
    }
    OutlinedTextField(
        value = text,
        onValueChange = {
            text = it
            onChange(it)
        },
        label = { Text("Bundle price") },
        prefix = { Text("£") },
        supportingText = if (fromListing) {
            { Text("Read from the listing") }
        } else {
            null
        },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
        shape = RoundedCornerShape(16.dp),
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun EmptyBundle(onScan: () -> Unit, onAdd: () -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .padding(top = 48.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            Modifier
                .size(120.dp)
                .clip(MaterialShapes.Cookie7Sided.toShape())
                .background(Brush.linearGradient(listOf(Violet, Cyan))),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Rounded.CameraAlt, null, tint = Color.White, modifier = Modifier.size(48.dp))
        }
        Spacer(Modifier.height(20.dp))
        Text("Snap a bundle to start flipping", style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
        Spacer(Modifier.height(8.dp))
        Text(
            "Point the camera at a pile of games or a listing. You can also share a screenshot to Flipnizzy, or add a game by name.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(horizontal = 24.dp),
        )
        Spacer(Modifier.height(20.dp))
        Button(onClick = onScan) {
            Icon(Icons.Rounded.CameraAlt, null, Modifier.size(18.dp))
            Spacer(Modifier.width(8.dp))
            Text("Open camera")
        }
        TextButton(onClick = onAdd) { Text("Add a game by name") }
    }
}

@Composable
private fun LogSheet(vm: MainViewModel, onDismiss: () -> Unit) {
    val logs by vm.logs.collectAsStateWithLifecycle()
    val fmt = remember { SimpleDateFormat("HH:mm:ss", Locale.UK) }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Activity", style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
            TextButton(onClick = vm::clearLogs) { Text("Clear") }
        }
        LazyColumn(contentPadding = PaddingValues(start = 20.dp, end = 20.dp, bottom = 32.dp)) {
            items(logs.asReversed()) { e ->
                val color = when (e.level) {
                    "error" -> MaterialTheme.colorScheme.error
                    "warn" -> Flip.colors.thin
                    "cex" -> Flip.colors.cex
                    "ebay" -> Flip.colors.ebay
                    "vinted" -> Flip.colors.vinted
                    "ai" -> MaterialTheme.colorScheme.primary
                    else -> MaterialTheme.colorScheme.onSurfaceVariant
                }
                Row(Modifier.padding(vertical = 4.dp)) {
                    Text(fmt.format(Date(e.t)), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.outline, modifier = Modifier.width(64.dp))
                    Text(e.level.uppercase(), style = MaterialTheme.typography.labelSmall, color = color, modifier = Modifier.width(48.dp))
                    Text(e.text, style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}
