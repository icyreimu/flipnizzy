plugins {
    alias(libs.plugins.android.application) apply false
    // AGP 9 compiles Kotlin itself, so kotlin-android is never applied. Declaring it here only pins
    // the Kotlin Gradle plugin to the same version as the Compose compiler plugin below.
    alias(libs.plugins.kotlin.android) apply false
    alias(libs.plugins.kotlin.compose) apply false
}
