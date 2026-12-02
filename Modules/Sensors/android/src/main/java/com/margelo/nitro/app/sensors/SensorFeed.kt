package com.margelo.nitro.app.sensors

import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler

/**
 * One listener's sensors, registered with `SensorManager` while the listener
 * lives and the app is in the foreground (sensors left running in the
 * background drain the battery, so expo-sensors pauses them too). Readings
 * reach `emit` no more often than `intervalMs`.
 */
internal class SensorFeed<Reading>(
  private val manager: SensorManager,
  private val sensors: List<Sensor>,
  intervalMs: Double,
  private val handler: Handler,
  private val read: (SensorEvent) -> Reading?,
  private val emit: (Reading) -> Unit
) : SensorEventListener, AppForeground.Observer {
  private val intervalNanos = (intervalMs * 1_000_000).toLong()
  /** A little slack, so a sensor running at exactly the interval isn't thinned by jitter. */
  private val minimumGapNanos = intervalNanos * 9 / 10
  private var lastTimestamp: Long? = null
  private var isStopped = false
  private var isRegistered = false

  /** Registers the sensors, or throws when the system refuses one. */
  fun start() {
    synchronized(this) { register() }
    AppForeground.add(this)
  }

  fun stop() {
    AppForeground.remove(this)
    synchronized(this) {
      isStopped = true
      unregister()
    }
  }

  override fun onForegroundChanged(isForeground: Boolean) = synchronized(this) {
    if (isStopped) return@synchronized
    if (isForeground) register() else unregister()
  }

  private fun register() {
    if (isRegistered) return
    // The sampling period is only a hint; `onSensorChanged` thins the rest.
    val periodUs = (intervalNanos / 1000).toInt()
    for (sensor in sensors) {
      if (!manager.registerListener(this, sensor, periodUs, handler)) {
        manager.unregisterListener(this)
        throw IllegalStateException("The system refused to start the ${sensor.name} sensor.")
      }
    }
    isRegistered = true
  }

  private fun unregister() {
    if (!isRegistered) return
    manager.unregisterListener(this)
    isRegistered = false
  }

  // Runs on the module's sensor thread.
  override fun onSensorChanged(event: SensorEvent) {
    val reading = read(event) ?: return
    val last = lastTimestamp
    if (last != null && event.timestamp - last < minimumGapNanos) return
    lastTimestamp = event.timestamp
    emit(reading)
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
}
