package com.margelo.nitro.app.splashscreen

/**
 * The fade nitro-ui's `Window.hideSplashScreen()` doesn't have. NitroActivity
 * holds the system splash with AndroidX SplashScreen's keep-on-screen
 * condition, but sets no exit animation; `SplashScreenExit` adds one to each
 * Activity, and this tells it how long to fade.
 */
class HybridSplashScreen : HybridSplashScreenSpec() {
  // Android's launch theme draws the splash; there's no storyboard.
  override val launchStoryboardName: String = ""

  override fun prepareFade(duration: Double): Boolean {
    require(duration.isFinite() && duration >= 0) { "The fade duration must be 0 or more milliseconds, not $duration." }
    return SplashScreenExit.fadeOnExit(duration.toLong())
  }

  companion object : HybridSplashScreenSpec.Companion {
    override fun constructor() = HybridSplashScreen()
  }
}
