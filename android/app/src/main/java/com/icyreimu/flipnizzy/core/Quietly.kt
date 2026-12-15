package com.icyreimu.flipnizzy.core

/**
 * Runs [block] and ignores a failure. For best-effort steps where there's nothing useful to do if they
 * fail, e.g. opening a link with no browser installed, or tidying up a WebView that's already gone.
 */
inline fun quietly(block: () -> Unit) {
    try {
        block()
    } catch (_: Exception) {
        // best effort, see above
    }
}
