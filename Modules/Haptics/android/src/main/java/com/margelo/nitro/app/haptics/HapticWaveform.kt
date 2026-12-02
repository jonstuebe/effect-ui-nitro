package com.margelo.nitro.app.haptics

import android.os.VibrationEffect

/**
 * A short vibration standing in for an iOS feedback type. The timings (ms)
 * and amplitudes (0-255) are expo-haptics', so the two libraries feel alike.
 * A device without amplitude control vibrates at its default strength for
 * each non-zero step.
 */
class HapticWaveform(private val timings: LongArray, private val amplitudes: IntArray) {
  val effect: VibrationEffect get() = VibrationEffect.createWaveform(timings, amplitudes, -1)

  companion object {
    fun of(style: ImpactFeedbackStyle) = when (style) {
      ImpactFeedbackStyle.LIGHT, ImpactFeedbackStyle.SOFT -> HapticWaveform(longArrayOf(0, 50), intArrayOf(0, 30))
      ImpactFeedbackStyle.MEDIUM, ImpactFeedbackStyle.RIGID -> HapticWaveform(longArrayOf(0, 43), intArrayOf(0, 50))
      ImpactFeedbackStyle.HEAVY -> HapticWaveform(longArrayOf(0, 60), intArrayOf(0, 70))
    }

    fun of(type: NotificationFeedbackType) = when (type) {
      NotificationFeedbackType.SUCCESS -> HapticWaveform(longArrayOf(0, 40, 100, 40), intArrayOf(0, 50, 0, 60))
      NotificationFeedbackType.WARNING -> HapticWaveform(longArrayOf(0, 40, 120, 60), intArrayOf(0, 40, 0, 60))
      NotificationFeedbackType.ERROR -> HapticWaveform(longArrayOf(0, 60, 100, 40, 80, 50), intArrayOf(0, 50, 0, 40, 0, 50))
    }

    val selection = HapticWaveform(longArrayOf(0, 50), intArrayOf(0, 30))
  }
}
