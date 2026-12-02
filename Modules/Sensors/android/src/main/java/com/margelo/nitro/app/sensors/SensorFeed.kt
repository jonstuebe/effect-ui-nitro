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
 * reach `emit` once per `intervalMs`, on a schedule of due times: a sensor
 * running faster than the interval (the sampling period is only a hint)
 * delivers the first reading at or after each due time, so a 15 Hz sensor
 * at 100 ms still delivers 10 a second rather than every second reading.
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
  private val slackNanos = intervalNanos / 10
  /** When the next reading is due, in the sensor's timestamp clock; null until the first. */
  @Volatile private var dueTimestamp: Long? = null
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
    // Start a fresh schedule, so time spent paused isn't owed as a burst of readings.
    dueTimestamp = null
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
    val now = event.timestamp
    val due = dueTimestamp
    if (due != null && now < due - slackNanos) return
    // The next reading is due one interval after this one was due, so a
    // reading that arrives late doesn't push the schedule back. When the
    // sensor has fallen a whole interval behind (it's slower than the
    // interval, or a reading went missing), restart the schedule from now.
    dueTimestamp = if (due == null || now - due >= intervalNanos) now + intervalNanos else due + intervalNanos
    emit(reading)
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
}
