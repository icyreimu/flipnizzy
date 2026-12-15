@file:OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)

package com.icyreimu.flipnizzy.ui.history

import kotlinx.coroutines.withContext
import kotlinx.coroutines.Dispatchers
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.runtime.produceState
import android.text.format.DateUtils
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.DeleteSweep
import androidx.compose.material.icons.rounded.History
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MediumFlexibleTopAppBar
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.icyreimu.flipnizzy.core.Pricing
import com.icyreimu.flipnizzy.core.Pricing.gbp
import com.icyreimu.flipnizzy.core.Pricing.signed
import com.icyreimu.flipnizzy.data.HistoryEntry
import com.icyreimu.flipnizzy.ui.Images
import com.icyreimu.flipnizzy.ui.MainViewModel
import com.icyreimu.flipnizzy.ui.theme.Flip

/** Previously priced bundles. Port of the History drawer in renderer/app.js. */
@Composable
fun HistoryScreen(vm: MainViewModel, onBack: () -> Unit) {
    val history by vm.history.collectAsStateWithLifecycle()
    val settings by vm.settings.collectAsStateWithLifecycle()
    var confirmClear by remember { mutableStateOf(false) }
    val scrollBehavior = TopAppBarDefaults.exitUntilCollapsedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            MediumFlexibleTopAppBar(
                title = { Text("History") },
                subtitle = { Text(if (settings.saveHistory) "${history.size} saved bundles" else "Saving is off in Settings") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, "Back") } },
                actions = {
                    IconButton(onClick = { confirmClear = true }, enabled = history.isNotEmpty()) {
                        Icon(Icons.Rounded.DeleteSweep, "Clear history")
                    }
                },
                scrollBehavior = scrollBehavior,
            )
        },
    ) { padding ->
        if (history.isEmpty()) {
            Column(
                Modifier
                    .fillMaxSize()
                    .padding(padding)
                    .padding(32.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Box(
                    Modifier
                        .size(96.dp)
                        .clip(MaterialShapes.Clover4Leaf.toShape())
                        .background(MaterialTheme.colorScheme.secondaryContainer),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Rounded.History, null, tint = MaterialTheme.colorScheme.onSecondaryContainer, modifier = Modifier.size(40.dp))
                }
                Spacer(Modifier.height(16.dp))
                Text("No bundles yet", style = MaterialTheme.typography.titleLarge)
                Text(
                    "Every bundle you price is kept here so you can reopen it later.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        } else {
            LazyColumn(
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = padding.calculateTopPadding() + 4.dp, bottom = 32.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxSize(),
            ) {
                items(history, key = { it.id }) { entry ->
                    HistoryRow(
                        entry = entry,
                        summary = summarize(entry, vm),
                        onOpen = {
                            vm.restore(entry)
                        },
                        onDelete = { vm.deleteHistory(entry.id) },
                        modifier = Modifier.animateItem(),
                    )
                }
            }
        }
    }

    if (confirmClear) {
        AlertDialog(
            onDismissRequest = { confirmClear = false },
            title = { Text("Clear history?") },
            text = { Text("All ${history.size} saved bundles will be deleted. This can't be undone.") },
            confirmButton = {
                TextButton(onClick = {
                    vm.clearHistory()
                    confirmClear = false
                }) { Text("Clear") }
            },
            dismissButton = { TextButton(onClick = { confirmClear = false }) { Text("Cancel") } },
        )
    }
}

private data class EntrySummary(val names: String, val value: String, val verdict: String?, val kind: Pricing.Kind?)

private fun summarize(e: HistoryEntry, vm: MainViewModel): EntrySummary {
    val s = vm.settings.value
    val included = e.items.filter { it.included }
    val t = Pricing.totals(included, s)
    val v = Pricing.verdict(t, e.cost, s.targetProfit)
    val names = e.items.joinToString(", ") { it.displayName }
    val verdict = if (v.kind != null && v.profit != null) "${v.kind.title} ${signed(v.profit)}" else null
    return EntrySummary(names, if (v.value > 0) "Up to ${gbp(v.value)} via ${v.route}" else "No prices", verdict, v.kind)
}

@Composable
private fun HistoryRow(entry: HistoryEntry, summary: EntrySummary, onOpen: () -> Unit, onDelete: () -> Unit, modifier: Modifier = Modifier) {
    // Decoded in the background so scrolling stays smooth.
    val thumb by produceState<ImageBitmap?>(null, entry.thumb) {
        value = withContext(Dispatchers.Default) { Images.fromBase64(entry.thumb)?.asImageBitmap() }
    }
    val flip = Flip.colors
    Card(
        onClick = onOpen,
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer),
        modifier = modifier.fillMaxWidth(),
    ) {
        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier
                    .size(64.dp)
                    .clip(RoundedCornerShape(18.dp))
                    .background(MaterialTheme.colorScheme.surfaceContainerHighest),
            ) {
                val bitmap = thumb // a delegated value can't be smart-cast
                if (bitmap != null) {
                    Image(bitmap, null, contentScale = ContentScale.Crop, modifier = Modifier.size(64.dp))
                }
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    "${entry.items.size} game${if (entry.items.size == 1) "" else "s"} · " +
                        DateUtils.getRelativeTimeSpanString(entry.savedAt).toString(),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(summary.names, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Spacer(Modifier.height(2.dp))
                Text(summary.value, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold)
                summary.verdict?.let {
                    Text(
                        it,
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.Bold,
                        color = when (summary.kind) {
                            Pricing.Kind.GOOD -> flip.good
                            Pricing.Kind.THIN -> flip.thin
                            else -> flip.bad
                        },
                    )
                }
            }
            IconButton(onClick = onDelete) { Icon(Icons.Rounded.DeleteOutline, "Delete") }
        }
    }
}
