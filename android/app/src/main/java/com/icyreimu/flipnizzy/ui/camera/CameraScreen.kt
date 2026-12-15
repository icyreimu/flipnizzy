@file:OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)

package com.icyreimu.flipnizzy.ui.camera

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.provider.Settings as AndroidSettings
import android.util.Size
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.compose.CameraXViewfinder
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.SurfaceRequest
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.FlashOff
import androidx.compose.material.icons.rounded.FlashOn
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.ShoppingBasket
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.icyreimu.flipnizzy.core.Pricing
import com.icyreimu.flipnizzy.ui.Images
import com.icyreimu.flipnizzy.ui.MainViewModel
import com.icyreimu.flipnizzy.ui.StatusKind
import com.icyreimu.flipnizzy.ui.common.StatusDot
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Holds the bound camera so the buttons can use it. */
private class CameraHandle {
    var camera by mutableStateOf<Camera?>(null)
    var capture: ImageCapture? = null
    var torch by mutableStateOf(false)
}

/** The home screen: point the camera at a pile of games (or a listing on another screen) and tap the shutter. */
@Composable
fun CameraScreen(
    vm: MainViewModel,
    onOpenBundle: () -> Unit,
    onOpenHistory: () -> Unit,
    onOpenSettings: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val settings by vm.settings.collectAsStateWithLifecycle()
    val status by vm.status.collectAsStateWithLifecycle()
    val items by vm.items.collectAsStateWithLifecycle()

    fun granted() = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
    var hasPermission by remember { mutableStateOf(granted()) }
    var denials by rememberSaveable { mutableIntStateOf(0) }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        hasPermission = ok
        if (!ok) denials++
    }
    LaunchedEffect(Unit) { if (!hasPermission) permission.launch(Manifest.permission.CAMERA) }
    LifecycleResumeEffect(Unit) {
        hasPermission = granted() // back from system settings
        onPauseOrDispose { }
    }

    // "Add to bundle" vs "New bundle" for the next shot; starts from the setting.
    var append by rememberSaveable { mutableStateOf(settings.newScanMode == "append") }
    val hasBundle = items.isNotEmpty()

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? ->
        if (uri != null) {
            scope.launch {
                val bmp = withContext(Dispatchers.IO) { runCatching { Images.decode(context.contentResolver, uri) }.getOrNull() }
                if (bmp != null) vm.scanBitmap(bmp, "gallery", append && hasBundle)
            }
        }
    }
    fun pickPhoto() = picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))

    val handle = remember { CameraHandle() }
    val executor = remember { Executors.newSingleThreadExecutor() }
    DisposableEffect(Unit) { onDispose { executor.shutdown() } }
    var capturing by remember { mutableStateOf(false) }
    val flash = remember { Animatable(0f) }
    var cameraError by remember { mutableStateOf<String?>(null) }

    fun shoot() {
        val capture = handle.capture ?: return
        if (capturing) return
        capturing = true
        if (settings.haptics) haptics.performHapticFeedback(HapticFeedbackType.LongPress)
        scope.launch {
            launch {
                flash.snapTo(0.85f)
                flash.animateTo(0f, tween(320))
            }
            try {
                val bmp = capture.takeBitmap(executor)
                vm.scanBitmap(bmp, "camera", append && hasBundle)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                cameraError = "Couldn't take the photo: ${e.message}"
            } finally {
                capturing = false
            }
        }
    }

    Box(
        Modifier
            .fillMaxSize()
            .background(Color.Black),
    ) {
        if (hasPermission) {
            CameraViewfinder(
                handle = handle,
                onError = { cameraError = it },
                modifier = Modifier
                    .fillMaxSize()
                    .pointerInput(Unit) {
                        detectTransformGestures { _, _, zoom, _ ->
                            val cam = handle.camera ?: return@detectTransformGestures
                            val state = cam.cameraInfo.zoomState.value ?: return@detectTransformGestures
                            val next = (state.zoomRatio * zoom).coerceIn(state.minZoomRatio, state.maxZoomRatio)
                            cam.cameraControl.setZoomRatio(next)
                        }
                    },
            )
            GuideFrame(Modifier.fillMaxSize())
        } else {
            PermissionCard(
                permanentlyDenied = denials >= 2,
                onAllow = {
                    if (denials >= 2) {
                        context.startActivity(
                            Intent(AndroidSettings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)),
                        )
                    } else {
                        permission.launch(Manifest.permission.CAMERA)
                    }
                },
                onPick = ::pickPhoto,
                modifier = Modifier.align(Alignment.Center),
            )
        }

        // Shutter flash
        Box(
            Modifier
                .fillMaxSize()
                .graphicsLayer { alpha = flash.value }
                .background(Color.White),
        )

        // ── Top: status + history + settings ──
        Box(
            Modifier
                .statusBarsPadding()
                .padding(horizontal = 16.dp, vertical = 8.dp)
                .fillMaxWidth(),
        ) {
            Surface(
                shape = CircleShape,
                color = Color.Black.copy(alpha = 0.5f),
                contentColor = Color.White,
                modifier = Modifier
                    .align(Alignment.CenterStart)
                    .padding(end = 164.dp),
            ) {
                Row(Modifier.padding(horizontal = 14.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically) {
                    StatusDot(status.kind)
                    Spacer(Modifier.width(8.dp))
                    Text(
                        cameraError ?: status.text,
                        style = MaterialTheme.typography.labelLarge,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            Row(Modifier.align(Alignment.CenterEnd), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val cam = handle.camera
                if (cam != null && cam.cameraInfo.hasFlashUnit()) {
                    GlassIconButton(
                        onClick = {
                            handle.torch = !handle.torch
                            cam.cameraControl.enableTorch(handle.torch)
                        },
                    ) { Icon(if (handle.torch) Icons.Rounded.FlashOn else Icons.Rounded.FlashOff, "Torch") }
                }
                GlassIconButton(onClick = onOpenHistory) { Icon(Icons.Rounded.History, "History") }
                GlassIconButton(onClick = onOpenSettings) { Icon(Icons.Rounded.Settings, "Settings") }
            }
        }

        // ── Bottom: mode, gallery, shutter, bundle ──
        Column(
            Modifier
                .align(Alignment.BottomCenter)
                .navigationBarsPadding()
                .padding(bottom = 20.dp)
                .fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            AnimatedVisibility(visible = hasBundle, enter = fadeIn(), exit = fadeOut()) {
                SingleChoiceSegmentedButtonRow(Modifier.padding(bottom = 16.dp).widthIn(max = 340.dp)) {
                    val options = listOf(false to "New bundle", true to "Add to bundle")
                    options.forEachIndexed { i, (value, label) ->
                        SegmentedButton(
                            selected = append == value,
                            onClick = { append = value },
                            shape = SegmentedButtonDefaults.itemShape(i, options.size),
                            colors = SegmentedButtonDefaults.colors(
                                inactiveContainerColor = Color.Black.copy(alpha = 0.45f),
                                inactiveContentColor = Color.White,
                            ),
                        ) { Text(label) }
                    }
                }
            }

            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 28.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                GlassIconButton(onClick = ::pickPhoto, size = 56) { Icon(Icons.Rounded.PhotoLibrary, "Pick a screenshot or photo") }

                Shutter(
                    busy = capturing || status.kind == StatusKind.BUSY,
                    enabled = hasPermission && handle.camera != null && !capturing,
                    onClick = ::shoot,
                )

                BundleButton(
                    count = items.size,
                    best = if (hasBundle) {
                        val included = items.filter { it.included }
                        Pricing.verdict(Pricing.totals(included, settings), null, settings.targetProfit).value
                    } else {
                        null
                    },
                    onClick = onOpenBundle,
                )
            }
            Text(
                if (hasPermission) "Fit the games or the listing in the frame — pinch to zoom" else "",
                color = Color.White.copy(alpha = 0.75f),
                style = MaterialTheme.typography.labelMedium,
                modifier = Modifier.padding(top = 14.dp),
            )
        }
    }
}

@Composable
private fun CameraViewfinder(handle: CameraHandle, onError: (String) -> Unit, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    var request by remember { mutableStateOf<SurfaceRequest?>(null) }

    LaunchedEffect(lifecycleOwner) {
        val provider = cameraProvider(context)
        val preview = Preview.Builder().build()
        preview.setSurfaceProvider { req -> request = req }
        val capture = ImageCapture.Builder()
            .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
            .setResolutionSelector(
                ResolutionSelector.Builder()
                    .setResolutionStrategy(
                        ResolutionStrategy(Size(2048, 1536), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER),
                    )
                    .build(),
            )
            .build()
        try {
            provider.unbindAll()
            handle.camera = provider.bindToLifecycle(lifecycleOwner, CameraSelector.DEFAULT_BACK_CAMERA, preview, capture)
            handle.capture = capture
            awaitCancellation()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            onError("Camera unavailable: ${e.message}")
        } finally {
            handle.camera = null
            handle.capture = null
            handle.torch = false
            provider.unbind(preview, capture)
        }
    }

    request?.let { CameraXViewfinder(surfaceRequest = it, modifier = modifier) }
}

/** Gets the CameraX provider without blocking (works on every CameraX version). */
private suspend fun cameraProvider(context: Context): ProcessCameraProvider = suspendCancellableCoroutine { cont ->
    val future = ProcessCameraProvider.getInstance(context)
    future.addListener(
        {
            val result = runCatching { future.get() }
            result.fold({ if (cont.isActive) cont.resume(it) }, { if (cont.isActive) cont.resumeWithException(it) })
        },
        ContextCompat.getMainExecutor(context),
    )
}

/** Takes one photo and returns it upright. */
private suspend fun ImageCapture.takeBitmap(executor: Executor): Bitmap = suspendCancellableCoroutine { cont ->
    takePicture(
        executor,
        object : ImageCapture.OnImageCapturedCallback() {
            override fun onCaptureSuccess(image: ImageProxy) {
                val result = runCatching { Images.rotate(Images.fit(image.toBitmap(), 2400), image.imageInfo.rotationDegrees) }
                image.close()
                result.fold({ if (cont.isActive) cont.resume(it) }, { if (cont.isActive) cont.resumeWithException(it) })
            }

            override fun onError(exception: ImageCaptureException) {
                if (cont.isActive) cont.resumeWithException(exception)
            }
        },
    )
}

/** Expressive shutter: a cookie-shaped button that spins while Flipnizzy is working. */
@Composable
private fun Shutter(busy: Boolean, enabled: Boolean, onClick: () -> Unit) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed) 0.86f else 1f,
        animationSpec = MaterialTheme.motionScheme.fastSpatialSpec(),
        label = "shutterScale",
    )
    val spin by rememberInfiniteTransition(label = "spin").animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(5000, easing = LinearEasing)),
        label = "spinAngle",
    )
    val outer = MaterialShapes.Cookie12Sided.toShape()
    val inner = MaterialShapes.Cookie9Sided.toShape()
    Box(
        Modifier
            .size(100.dp)
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            },
        contentAlignment = Alignment.Center,
    ) {
        Box(
            Modifier
                .size(100.dp)
                .graphicsLayer { rotationZ = if (busy) spin else 0f }
                .border(4.dp, Color.White, outer),
        )
        Box(
            Modifier
                .size(78.dp)
                .graphicsLayer { rotationZ = if (busy) -spin * 1.5f else 0f }
                .clip(inner)
                .background(if (enabled) MaterialTheme.colorScheme.primaryContainer else Color.Gray)
                .clickable(interactionSource = interaction, indication = ripple(), enabled = enabled, onClick = onClick),
            contentAlignment = Alignment.Center,
        ) {
            if (busy) {
                LoadingIndicator(color = MaterialTheme.colorScheme.onPrimaryContainer, modifier = Modifier.size(44.dp))
            } else {
                Icon(
                    Icons.Rounded.CameraAlt,
                    contentDescription = "Scan",
                    tint = MaterialTheme.colorScheme.onPrimaryContainer,
                    modifier = Modifier.size(34.dp),
                )
            }
        }
    }
}

@Composable
private fun BundleButton(count: Int, best: Double?, onClick: () -> Unit) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.width(72.dp)) {
        BadgedBox(
            badge = {
                if (count > 0) Badge(containerColor = MaterialTheme.colorScheme.tertiary) { Text("$count") }
            },
        ) {
            GlassIconButton(onClick = onClick, size = 56) { Icon(Icons.Rounded.ShoppingBasket, "Open bundle") }
        }
        Spacer(Modifier.height(6.dp))
        Text(
            if (best != null && best > 0) Pricing.gbp(best) else "Bundle",
            color = Color.White,
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
        )
    }
}

@Composable
private fun GlassIconButton(onClick: () -> Unit, size: Int = 44, content: @Composable () -> Unit) {
    IconButton(
        onClick = onClick,
        modifier = Modifier.size(size.dp),
        colors = IconButtonDefaults.iconButtonColors(
            containerColor = Color.Black.copy(alpha = 0.45f),
            contentColor = Color.White,
        ),
    ) { content() }
}

/** Corner brackets showing roughly what to fit in the shot. */
@Composable
private fun GuideFrame(modifier: Modifier = Modifier) {
    val color = Color.White.copy(alpha = 0.7f)
    Canvas(modifier) {
        val w = size.width
        val h = size.height
        val left = w * 0.08f
        val right = w * 0.92f
        val top = h * 0.17f
        val bottom = h * 0.70f
        val len = w * 0.09f
        val stroke = Stroke(width = 4.dp.toPx(), cap = StrokeCap.Round)
        fun corner(x: Float, y: Float, dx: Float, dy: Float) {
            drawLine(color, Offset(x, y), Offset(x + dx * len, y), stroke.width, StrokeCap.Round)
            drawLine(color, Offset(x, y), Offset(x, y + dy * len), stroke.width, StrokeCap.Round)
        }
        corner(left, top, 1f, 1f)
        corner(right, top, -1f, 1f)
        corner(left, bottom, 1f, -1f)
        corner(right, bottom, -1f, -1f)
        drawRoundRect(
            color = Color.White.copy(alpha = 0.06f),
            topLeft = Offset(left, top),
            size = androidx.compose.ui.geometry.Size(right - left, bottom - top),
            cornerRadius = CornerRadius(24.dp.toPx()),
        )
    }
}

@Composable
private fun PermissionCard(permanentlyDenied: Boolean, onAllow: () -> Unit, onPick: () -> Unit, modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier
            .padding(24.dp)
            .widthIn(max = 420.dp),
        shape = RoundedCornerShape(32.dp),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
    ) {
        Column(Modifier.padding(28.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(
                Modifier
                    .size(88.dp)
                    .clip(MaterialShapes.Sunny.toShape())
                    .background(MaterialTheme.colorScheme.primaryContainer),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Rounded.CameraAlt, null, tint = MaterialTheme.colorScheme.onPrimaryContainer, modifier = Modifier.size(40.dp))
            }
            Spacer(Modifier.height(20.dp))
            Text("Scan games with your camera", style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
            Spacer(Modifier.height(8.dp))
            Text(
                "Point it at a pile of games, a shelf, or a listing on another screen. Flipnizzy reads every title and prices it on CeX and eBay.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(24.dp))
            Button(onClick = onAllow, modifier = Modifier.fillMaxWidth()) {
                Text(if (permanentlyDenied) "Open app settings" else "Allow camera")
            }
            Spacer(Modifier.height(8.dp))
            OutlinedButton(onClick = onPick, modifier = Modifier.fillMaxWidth()) { Text("Pick a screenshot instead") }
        }
    }
}

