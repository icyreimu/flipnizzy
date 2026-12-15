package com.icyreimu.flipnizzy

import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

data class LogEntry(val t: Long, val level: String, val text: String)

/** The activity log (desktop: the Activity panel). Keeps the last 400 lines. */
class LogBook {
    private val _entries = MutableStateFlow<List<LogEntry>>(emptyList())
    val entries: StateFlow<List<LogEntry>> = _entries.asStateFlow()

    fun add(level: String, text: String) {
        Log.d("Flipnizzy", "[$level] $text")
        _entries.update { (it + LogEntry(System.currentTimeMillis(), level, text)).takeLast(400) }
    }

    fun clear() {
        _entries.value = emptyList()
    }
}
