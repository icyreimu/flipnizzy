package com.icyreimu.flipnizzy.net

import okhttp3.OkHttpClient
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Matches the Rust test image_detail_and_rejected_options in desktop/src-tauri/src/gemini.rs. */
class GeminiOptionsTest {

    private val gemini = GeminiClient(OkHttpClient(), prompt = "", schemaJson = "{}")

    @Test
    fun imageDetailMapsToMediaResolution() {
        assertEquals("MEDIA_RESOLUTION_MEDIUM", gemini.mediaResolutionFor("medium"))
        assertEquals("MEDIA_RESOLUTION_LOW", gemini.mediaResolutionFor("low"))
        assertNull(gemini.mediaResolutionFor("high"))
    }

    @Test
    fun findsTheSettingAModelRejected() {
        val cfg = JSONObject().put("thinkingConfig", JSONObject()).put("mediaResolution", "MEDIA_RESOLUTION_LOW")
        assertEquals("mediaResolution", gemini.rejectedOption(cfg, "Media resolution is not supported"))
        assertEquals("thinkingConfig", gemini.rejectedOption(cfg, "Thinking level is not supported"))
        assertNull(gemini.rejectedOption(JSONObject(), "media resolution"))
        assertNull(gemini.rejectedOption(cfg, "quota exceeded"))
    }
}
