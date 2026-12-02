package com.margelo.nitro.app.haptics

import android.content.Context
import android.os.Build
import android.os.Vibrator
import android.os.VibratorManager
import com.margelo.nitro.renderer.AndroidHost

/**
 * Haptics as `Vibrator` waveforms, as expo-haptics plays them. Needs the
 * `VIBRATE` permission, which the app's manifest declares.
 *
 * A device with no vibrator (most emulators) does nothing, so the calls
 * can't fail: haptics are a nicety, never worth an error.
 */
class HybridHaptics : HybridHapticsSpec() {
  // Read lazily: AndroidHost.context throws until the Activity attaches.
  private val vibrator: Vibrator
    get() {
      val context = AndroidHost.context.applicationContext
      return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        context.getSystemService(VibratorManager::class.java).defaultVibrator
      } else {
        @Suppress("DEPRECATION")
        context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
      }
    }

  override fun impact(style: ImpactFeedbackStyle) = play(HapticWaveform.of(style))

  override fun notification(type: NotificationFeedbackType) = play(HapticWaveform.of(type))

  override fun selection() = play(HapticWaveform.selection)

  private fun play(waveform: HapticWaveform) {
    val vibrator = try {
      vibrator
    } catch (_: IllegalStateException) {
      return // No Activity yet, so nothing on screen to give feedback for.
    }
    if (vibrator.hasVibrator()) vibrator.vibrate(waveform.effect)
  }

  companion object : HybridHapticsSpec.Companion {
    override fun constructor() = HybridHaptics()
  }
}
