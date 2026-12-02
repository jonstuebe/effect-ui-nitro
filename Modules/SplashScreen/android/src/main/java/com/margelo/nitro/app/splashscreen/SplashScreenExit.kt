package com.margelo.nitro.app.splashscreen

import android.os.Build
import android.window.SplashScreenView
import android.view.animation.AccelerateInterpolator
import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

/**
 * Takes over the Android 12+ splash screen's exit, as expo-splash-screen does,
 * so it can fade. The listener has to be set in onCreate, before the Activity
 * resumes: that's when Android decides whether the app animates the exit
 * itself. So it is set on every launch, and when nothing asked for a fade the
 * splash goes at once.
 *
 * Runs from NitroActivity.onCreate (package.json's `nitroUI.android.activityInitializer`).
 */
object SplashScreenExit : NitroActivityInitializer {
  // Main thread only: onCreate, the exit listener and JS calls all run there.
  private var fadeDuration: Long? = null
  private var waiting = false

  override fun onCreate(activity: NitroActivity) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    fadeDuration = null
    waiting = true
    activity.splashScreen.setOnExitAnimationListener { view -> exit(view) }
  }

  /** Fades the splash out over `duration` ms when it exits. False when there's none left to fade. */
  fun fadeOnExit(duration: Long): Boolean {
    if (!waiting) return false
    fadeDuration = duration
    return true
  }

  private fun exit(view: SplashScreenView) {
    waiting = false
    val duration = fadeDuration
    fadeDuration = null
    if (duration == null || duration == 0L) {
      view.remove()
      return
    }
    view.animate()
      .alpha(0f)
      .setDuration(duration)
      .setInterpolator(AccelerateInterpolator())
      .withEndAction { view.remove() }
      .start()
  }
}
