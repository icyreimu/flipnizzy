package com.icyreimu.flipnizzy.ui.report

import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.AddPhotoAlternate
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil3.compose.AsyncImage
import com.icyreimu.flipnizzy.core.Report
import com.icyreimu.flipnizzy.ui.MainViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

/**
 * Report a problem (or suggest something). Builds the same pre-filled GitHub issue as the desktop app
 * (core/Report.kt mirrors shared/runtime/report.js). A link can't carry a picture, so a screenshot goes
 * via the gallery (for GitHub) or the share sheet (email, Discord… for people without GitHub).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReportScreen(vm: MainViewModel, initialType: String, onBack: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snackbar = remember { SnackbarHostState() }
    val items by vm.items.collectAsStateWithLifecycle()
    val scan by vm.scan.collectAsStateWithLifecycle()
    val lastScan: Bitmap? = scan?.preview

    var kind by rememberSaveable { mutableStateOf(initialType) }
    var what by rememberSaveable { mutableStateOf("") }
    var steps by rememberSaveable { mutableStateOf("") }
    var withGames by rememberSaveable { mutableStateOf(initialType != "idea" && items.isNotEmpty()) }
    var withLog by rememberSaveable { mutableStateOf(true) }
    var withDevice by rememberSaveable { mutableStateOf(true) }
    var picked by rememberSaveable { mutableStateOf<Uri?>(null) }
    var useLastScan by rememberSaveable { mutableStateOf(false) }
    val hasShot = picked != null || (useLastScan && lastScan != null)

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) {
            picked = uri
            useLastScan = false
        }
    }

    fun draft() = vm.reportDraft(kind, what, steps, withGames && items.isNotEmpty(), withLog, withDevice, hasShot)

    fun needsText(): Boolean {
        if (what.isNotBlank()) return false
        scope.launch { snackbar.showSnackbar("Say what happened first") }
        return true
    }

    fun openOnGitHub() {
        if (needsText()) return
        scope.launch {
            // The last scan's photo isn't in the gallery yet: put it there so GitHub's file picker can find it.
            val saved = if (useLastScan && lastScan != null) withContext(Dispatchers.IO) { saveToGallery(context, lastScan) } else false
            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(Report.issueUrl(draft()).url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            when {
                saved -> snackbar.showSnackbar("Screenshot saved to Pictures/Flipnizzy: add it on GitHub with \"Paste, drop, or click to add files\"")
                useLastScan -> snackbar.showSnackbar("Couldn't save the screenshot here: use Share to send it")
                picked != null -> snackbar.showSnackbar("Add your screenshot on GitHub with \"Paste, drop, or click to add files\"")
            }
        }
    }

    fun share() {
        if (needsText()) return
        scope.launch {
            val d = draft()
            val image = withContext(Dispatchers.IO) { shareableShot(context, picked, if (useLastScan) lastScan else null) }
            val send = Intent(Intent.ACTION_SEND).apply {
                putExtra(Intent.EXTRA_SUBJECT, "Flipnizzy: " + Report.title(d))
                putExtra(Intent.EXTRA_TEXT, Report.text(d))
                if (image != null) {
                    type = "image/jpeg"
                    putExtra(Intent.EXTRA_STREAM, image)
                    clipData = ClipData.newRawUri("screenshot", image)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                } else {
                    type = "text/plain"
                }
            }
            context.startActivity(Intent.createChooser(send, "Send the report"))
        }
    }

    Scaffold(
        snackbarHost = { SnackbarHost(snackbar) },
        topBar = {
            TopAppBar(
                title = { Text(if (kind == "idea") "Suggest something" else "Report a problem") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, "Back") } },
            )
        },
        bottomBar = {
            Surface(color = MaterialTheme.colorScheme.surfaceContainer) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .navigationBarsPadding()
                        .imePadding()
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    OutlinedButton(onClick = ::share, modifier = Modifier.weight(1f)) { Text("Share…") }
                    Button(onClick = ::openOnGitHub, modifier = Modifier.weight(1.4f)) { Text("Open on GitHub") }
                }
            }
        },
    ) { padding ->
        Column(
            Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Report.TYPES.forEach { t ->
                    FilterChip(selected = kind == t.id, onClick = { kind = t.id }, label = { Text(t.label) })
                }
            }
            OutlinedTextField(
                value = what,
                onValueChange = { what = it },
                label = { Text(if (kind == "idea") "Your idea" else "What happened?") },
                placeholder = { Text(if (kind == "idea") "e.g. Show PlayStation trade-in prices too" else "e.g. Mario Kart 8 shows £14 cash but CeX says £18") },
                minLines = 3,
                shape = RoundedCornerShape(20.dp),
                modifier = Modifier.fillMaxWidth(),
            )
            if (kind != "idea") {
                OutlinedTextField(
                    value = steps,
                    onValueChange = { steps = it },
                    label = { Text("How can we make it happen? (optional)") },
                    minLines = 2,
                    shape = RoundedCornerShape(20.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
            }

            // Screenshot
            Surface(shape = RoundedCornerShape(24.dp), color = MaterialTheme.colorScheme.surfaceContainerHigh) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("Screenshot (optional)", style = MaterialTheme.typography.titleSmall)
                    if (hasShot) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            val shape = RoundedCornerShape(14.dp)
                            val mod = Modifier
                                .size(96.dp)
                                .clip(shape)
                            if (picked != null) {
                                AsyncImage(model = picked, contentDescription = "Screenshot", contentScale = ContentScale.Crop, modifier = mod)
                            } else if (lastScan != null) {
                                Image(lastScan.asImageBitmap(), "Last scan", contentScale = ContentScale.Crop, modifier = mod)
                            }
                            TextButton(onClick = {
                                picked = null
                                useLastScan = false
                            }) {
                                Icon(Icons.Rounded.Close, null)
                                Spacer(Modifier.size(6.dp))
                                Text("Remove")
                            }
                        }
                    } else {
                        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            FilledTonalButton(onClick = { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }) {
                                Icon(Icons.Rounded.AddPhotoAlternate, null)
                                Spacer(Modifier.size(8.dp))
                                Text("Choose one")
                            }
                            if (lastScan != null) {
                                FilledTonalButton(onClick = { useLastScan = true }) {
                                    Icon(Icons.Rounded.CameraAlt, null)
                                    Spacer(Modifier.size(8.dp))
                                    Text("Use the last scan")
                                }
                            }
                        }
                    }
                }
            }

            Column {
                Text("Include", style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(bottom = 4.dp))
                CheckRow(
                    if (items.isEmpty()) "The games in this scan (none yet)" else "The ${items.size} game${if (items.size == 1) "" else "s"} in this scan, with their prices",
                    withGames && items.isNotEmpty(),
                    enabled = items.isNotEmpty(),
                ) { withGames = it }
                CheckRow("The recent activity log", withLog) { withLog = it }
                CheckRow("Phone model and app version", withDevice) { withDevice = it }
            }

            Text(
                "Open on GitHub fills in a report for you to check and submit (a free GitHub account is needed). " +
                    "Nothing is sent until you press Create there. No GitHub? Share sends it by email, Discord or anything else.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(8.dp))
        }
    }
}

@Composable
private fun CheckRow(text: String, checked: Boolean, enabled: Boolean = true, onChange: (Boolean) -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 44.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Checkbox(checked = checked, onCheckedChange = onChange, enabled = enabled)
        Text(
            text,
            style = MaterialTheme.typography.bodyMedium,
            color = if (enabled) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/** Saves a bitmap to Pictures/Flipnizzy (Android 10+, no permission needed). False on older phones. */
private fun saveToGallery(context: Context, bitmap: Bitmap): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false
    val values = ContentValues().apply {
        put(MediaStore.Images.Media.DISPLAY_NAME, "flipnizzy-report-${System.currentTimeMillis()}.jpg")
        put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
        put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Flipnizzy")
    }
    val resolver = context.contentResolver
    val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) ?: return false
    return runCatching {
        resolver.openOutputStream(uri)?.use { bitmap.compress(Bitmap.CompressFormat.JPEG, 90, it) } ?: false
    }.getOrDefault(false).also { ok -> if (!ok) resolver.delete(uri, null, null) }
}

/** A copy of the screenshot that other apps may read (our FileProvider), for the share sheet. */
private fun shareableShot(context: Context, picked: Uri?, bitmap: Bitmap?): Uri? = runCatching {
    val dir = File(context.cacheDir, "reports").apply {
        deleteRecursively()
        mkdirs()
    }
    val file = File(dir, "flipnizzy-screenshot.jpg")
    when {
        picked != null -> context.contentResolver.openInputStream(picked)?.use { input -> file.outputStream().use { input.copyTo(it) } }
        bitmap != null -> file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 90, it) }
        else -> return@runCatching null
    }
    FileProvider.getUriForFile(context, "${context.packageName}.updates", file)
}.getOrNull()
