@file:OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)

package com.icyreimu.flipnizzy.ui.common

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.SuggestionChip
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.icyreimu.flipnizzy.core.Condition
import com.icyreimu.flipnizzy.core.Platforms
import com.icyreimu.flipnizzy.ui.StatusKind
import com.icyreimu.flipnizzy.ui.theme.Flip

@Composable
fun StatusDot(kind: StatusKind, size: Dp = 9.dp) {
    val color = when (kind) {
        StatusKind.IDLE -> Color(0xFF8A93A8)
        StatusKind.BUSY -> MaterialTheme.colorScheme.primary
        StatusKind.OK -> Flip.colors.good
        StatusKind.WARN -> Flip.colors.thin
        StatusKind.ERROR -> Flip.colors.bad
    }
    val pulse by rememberInfiniteTransition(label = "pulse").animateFloat(
        initialValue = 0.35f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(700), RepeatMode.Reverse),
        label = "pulseAlpha",
    )
    Box(
        Modifier
            .size(size)
            .graphicsLayer { alpha = if (kind == StatusKind.BUSY) pulse else 1f }
            .clip(CircleShape)
            .background(color),
    )
}

/** Small tonal chip with a label over a value: "Cash £4.00". */
@Composable
fun PriceChip(label: String, value: String, container: Color, content: Color, modifier: Modifier = Modifier) {
    Surface(shape = RoundedCornerShape(12.dp), color = container, contentColor = content, modifier = modifier) {
        Column(Modifier.padding(horizontal = 10.dp, vertical = 5.dp)) {
            Text(label, style = MaterialTheme.typography.labelSmall, color = content.copy(alpha = 0.8f))
            Text(value, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
        }
    }
}

/** Grey placeholder bar while a price loads. */
@Composable
fun Skeleton(width: Dp, height: Dp = 30.dp) {
    val a by rememberInfiniteTransition(label = "skel").animateFloat(
        initialValue = 0.35f,
        targetValue = 0.8f,
        animationSpec = infiniteRepeatable(tween(650), RepeatMode.Reverse),
        label = "skelAlpha",
    )
    Box(
        Modifier
            .width(width)
            .height(height)
            .graphicsLayer { alpha = a }
            .clip(RoundedCornerShape(10.dp))
            .background(MaterialTheme.colorScheme.surfaceContainerHighest),
    )
}

/** Add-a-game / fix-a-game dialog: title, console (with suggestions) and condition. */
@Composable
fun GameDialog(
    heading: String,
    confirmLabel: String,
    initialTitle: String,
    initialConsole: String,
    initialCondition: Condition,
    onDismiss: () -> Unit,
    onConfirm: (String, String, Condition) -> Unit,
) {
    var title by remember { mutableStateOf(initialTitle) }
    var console by remember { mutableStateOf(initialConsole) }
    var condition by remember { mutableStateOf(initialCondition) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(heading) },
        text = {
            Column {
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it },
                    label = { Text("Game title") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(
                    value = console,
                    onValueChange = { console = it },
                    label = { Text("Console") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                val suggestions = Platforms.NAMES.filter {
                    (console.isBlank() || it.contains(console.trim(), ignoreCase = true)) && !it.equals(console.trim(), ignoreCase = true)
                }
                if (suggestions.isNotEmpty()) {
                    LazyRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.padding(top = 6.dp),
                    ) {
                        items(suggestions) { name ->
                            SuggestionChip(onClick = { console = name }, label = { Text(name) })
                        }
                    }
                }
                Spacer(Modifier.height(16.dp))
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                    Condition.entries.forEachIndexed { i, c ->
                        SegmentedButton(
                            selected = condition == c,
                            onClick = { condition = c },
                            shape = SegmentedButtonDefaults.itemShape(i, Condition.entries.size),
                        ) { Text(c.label, maxLines = 1) }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = { onConfirm(title, console, condition) }, enabled = title.isNotBlank()) { Text(confirmLabel) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

@Composable
fun SectionLabel(text: String, modifier: Modifier = Modifier) {
    Row(modifier.padding(start = 20.dp, end = 20.dp, top = 20.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(text, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
    }
}
