@file:OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class, ExperimentalLayoutApi::class)

package com.icyreimu.flipnizzy.ui.bundle

import com.icyreimu.flipnizzy.core.quietly
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import com.icyreimu.flipnizzy.core.Condition
import com.icyreimu.flipnizzy.core.GameItem
import com.icyreimu.flipnizzy.core.Part
import com.icyreimu.flipnizzy.core.PartKind
import com.icyreimu.flipnizzy.core.Platforms
import com.icyreimu.flipnizzy.core.Pricing
import com.icyreimu.flipnizzy.core.Pricing.gbp
import com.icyreimu.flipnizzy.core.Settings
import com.icyreimu.flipnizzy.core.dataOrNull
import com.icyreimu.flipnizzy.ui.MainViewModel
import com.icyreimu.flipnizzy.ui.common.PriceChip
import com.icyreimu.flipnizzy.ui.common.Skeleton
import com.icyreimu.flipnizzy.ui.theme.Flip

/** One game: what the AI read, its CeX prices and its recent eBay sales. Port of cardHTML() in renderer/app.js. */
@Composable
fun ItemCard(
    item: GameItem,
    settings: Settings,
    onInclude: (Boolean) -> Unit,
    onRetry: (PartKind) -> Unit,
    onSolve: (String) -> Unit,
    onEdit: () -> Unit,
    onRemove: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val uri = LocalUriHandler.current
    val flip = Flip.colors
    val cex = item.cex.dataOrNull()
    val platform = item.platform
    val open = { url: String -> quietly { uri.openUri(url) } }

    Card(
        shape = RoundedCornerShape(28.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer),
        modifier = modifier
            .fillMaxWidth()
            .alpha(if (item.included) 1f else 0.55f)
            .animateContentSize(MaterialTheme.motionScheme.defaultSpatialSpec()),
    ) {
        Column(Modifier.padding(16.dp)) {
            // ── Header: art, title, chips, include switch ──
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier
                        .size(64.dp)
                        .clip(MaterialShapes.Cookie4Sided.toShape())
                        .background(MaterialTheme.colorScheme.secondaryContainer)
                        .clickable { open(cex?.url ?: MainViewModel.cexSearchUrl(item)) },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        Platforms.short(platform),
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.Black,
                        color = MaterialTheme.colorScheme.onSecondaryContainer,
                    )
                    if (!cex?.image.isNullOrEmpty()) {
                        AsyncImage(
                            model = cex.image,
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.matchParentSize(),
                        )
                    }
                }
                Spacer(Modifier.width(14.dp))
                Column(Modifier.weight(1f)) {
                    Text(
                        item.displayName,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (cex != null && !cex.name.equals(item.title, ignoreCase = true)) {
                        Text(
                            "AI read: ${item.title}",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Spacer(Modifier.height(4.dp))
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        if (platform.isNotBlank()) Tag(platform, MaterialTheme.colorScheme.secondaryContainer, MaterialTheme.colorScheme.onSecondaryContainer)
                        if (item.condition != Condition.BOXED) Tag(item.condition.label, MaterialTheme.colorScheme.tertiaryContainer, MaterialTheme.colorScheme.onTertiaryContainer)
                        if (item.confidence < 0.6) Tag("Check title", flip.thin.copy(alpha = 0.2f), flip.thin, warn = true)
                    }
                }
                Switch(checked = item.included, onCheckedChange = onInclude)
            }

            Spacer(Modifier.height(14.dp))

            // ── CeX ──
            PartRow(label = "CeX", color = flip.cex) {
                when (val p = item.cex) {
                    Part.Loading -> {
                        Skeleton(76.dp)
                        Skeleton(86.dp)
                    }
                    is Part.Failed -> ErrorRow(p, onRetry = { onRetry(PartKind.CEX) }, onSolve = onSolve)
                    is Part.Ok -> {
                        val c = p.data
                        if (c == null) {
                            Muted("Not found on CeX")
                        } else {
                            PriceChip("Cash", gbp(c.cash), flip.cex.copy(alpha = 0.16f), MaterialTheme.colorScheme.onSurface)
                            PriceChip("Voucher", gbp(c.voucher), MaterialTheme.colorScheme.surfaceContainerHighest, MaterialTheme.colorScheme.onSurface)
                            if (c.sell > 0) PriceChip("CeX sells", gbp(c.sell), MaterialTheme.colorScheme.surfaceContainerHigh, MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }

            Spacer(Modifier.height(10.dp))

            // ── eBay ──
            PartRow(label = "eBay", color = flip.ebay) {
                when (val p = item.ebay) {
                    Part.Loading -> {
                        Skeleton(54.dp)
                        Skeleton(54.dp)
                        Skeleton(54.dp)
                    }
                    is Part.Failed -> ErrorRow(p, onRetry = { onRetry(PartKind.EBAY) }, onSolve = onSolve)
                    is Part.Ok -> {
                        val st = p.data?.let { Pricing.ebayStats(it.sales, settings) }
                        val skipped = p.data?.skipped ?: 0
                        if (st == null || st.sales.isEmpty()) {
                            Muted("No recent sold listings" + if (skipped > 0) " · $skipped skipped" else "")
                        } else {
                            PriceChip(
                                settings.statLabel.replaceFirstChar { it.uppercase() },
                                gbp(st.value),
                                flip.ebay.copy(alpha = 0.18f),
                                MaterialTheme.colorScheme.onSurface,
                            )
                            st.sales.forEach { sale ->
                                Surface(
                                    onClick = { if (sale.link.isNotEmpty()) open(sale.link) },
                                    shape = RoundedCornerShape(12.dp),
                                    color = MaterialTheme.colorScheme.surfaceContainerHighest,
                                ) {
                                    Column(Modifier.padding(horizontal = 9.dp, vertical = 5.dp)) {
                                        Text(
                                            gbp(sale.price) + if (sale.bestOffer) "*" else "",
                                            style = MaterialTheme.typography.labelLarge,
                                            fontWeight = FontWeight.SemiBold,
                                        )
                                        if (sale.date.isNotEmpty()) {
                                            Text(
                                                shortDate(sale.date),
                                                style = MaterialTheme.typography.labelSmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                        }
                                    }
                                }
                            }
                            if (skipped > 0) Muted("$skipped skipped")
                        }
                    }
                }
            }

            // ── Actions ──
            Row(Modifier.fillMaxWidth().padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = { open(cex?.url ?: MainViewModel.cexSearchUrl(item)) }) {
                    Text("CeX", color = flip.cex)
                    Spacer(Modifier.width(4.dp))
                    Icon(Icons.AutoMirrored.Rounded.OpenInNew, null, Modifier.size(16.dp), tint = flip.cex)
                }
                val ebayUrl = item.ebay.dataOrNull()?.url
                TextButton(onClick = { ebayUrl?.let { open(it) } }, enabled = ebayUrl != null) {
                    Text("eBay", color = if (ebayUrl != null) flip.ebay else Color.Unspecified)
                    Spacer(Modifier.width(4.dp))
                    Icon(Icons.AutoMirrored.Rounded.OpenInNew, null, Modifier.size(16.dp), tint = if (ebayUrl != null) flip.ebay else MaterialTheme.colorScheme.outline)
                }
                Spacer(Modifier.weight(1f))
                IconButton(onClick = onEdit) { Icon(Icons.Rounded.Edit, "Fix the title and search again") }
                IconButton(onClick = onRemove) { Icon(Icons.Rounded.Close, "Remove") }
            }
        }
    }
}

@Composable
private fun PartRow(label: String, color: Color, content: @Composable () -> Unit) {
    Row(verticalAlignment = Alignment.Top) {
        Text(
            label,
            color = color,
            style = MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.Black,
            modifier = Modifier
                .width(44.dp)
                .padding(top = 8.dp),
        )
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier.weight(1f),
        ) { content() }
    }
}

@Composable
private fun ErrorRow(p: Part.Failed, onRetry: () -> Unit, onSolve: (String) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(
            if (p.challengeUrl != null) Icons.Rounded.Warning else Icons.Rounded.ErrorOutline,
            null,
            tint = MaterialTheme.colorScheme.error,
            modifier = Modifier.size(18.dp),
        )
        Spacer(Modifier.width(6.dp))
        Text(
            p.error,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.error,
            maxLines = 3,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f, fill = false),
        )
    }
    if (p.challengeUrl != null) {
        TextButton(onClick = { onSolve(p.challengeUrl) }) { Text(when (p.reason) { "signin" -> "Sign in"; "blocked" -> "Open eBay"; else -> "Solve" }) }
    }
    TextButton(onClick = onRetry) { Text("Retry") }
}

@Composable
private fun Muted(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(top = 6.dp),
    )
}

@Composable
private fun Tag(text: String, container: Color, content: Color, warn: Boolean = false) {
    Surface(shape = RoundedCornerShape(8.dp), color = container, contentColor = content) {
        Row(Modifier.padding(horizontal = 8.dp, vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
            if (warn) {
                Icon(Icons.Rounded.Warning, null, Modifier.size(12.dp))
                Spacer(Modifier.width(3.dp))
            }
            Text(text, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Medium, maxLines = 1)
        }
    }
}

private val thisYear = java.util.Calendar.getInstance().get(java.util.Calendar.YEAR).toString()
private fun shortDate(d: String) = d.replace(Regex("""\s+$thisYear$"""), "")
