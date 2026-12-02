package com.margelo.nitro.app.sensors

import android.app.Application
import android.content.Context
import android.hardware.SensorEvent
import android.hardware.SensorManager
import android.os.Handler
import android.os.HandlerThread
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost

/**
 * The motion sensors, through `SensorManager`. A port of expo-sensors'
 * Android modules. Each listener registers its own sensors, so listeners at
 * different intervals don't affect each other.
 */
class HybridSensors : HybridSensorsSpec() {
  // Read lazily: AndroidHost.context throws until the Activity attaches.
  private val context: Context get() = AndroidHost.context.applicationContext
  private val manager: SensorManager
    get() = context.getSystemService(SensorManager::class.java)
      ?: throw IllegalStateException("This device has no sensor service.")

  override fun isAvailable(sensor: SensorType): Boolean {
    val manager = context.getSystemService(SensorManager::class.java) ?: return false
    return sensor.androidTypes.all { manager.getDefaultSensor(it) != null }
  }

  // None of these sensors needs a runtime permission on Android.
  override fun getPermissions(): Promise<MotionPermission> =
    Promise.resolved(MotionPermission(MotionPermissionStatus.GRANTED, true))

  override fun requestPermissions(): Promise<MotionPermission> = getPermissions()

  override fun addAccelerometerListener(
    intervalMs: Double,
    onReading: Callback<(reading: AxisReading) -> Unit>,
    onError: Callback<(message: String) -> Unit>
  ): ListenerSubscription = add(SensorType.ACCELEROMETER, intervalMs, { it.toAccelerometerReading() }, onReading)

  override fun addGyroscopeListener(
    intervalMs: Double,
    onReading: Callback<(reading: AxisReading) -> Unit>,
    onError: Callback<(message: String) -> Unit>
  ): ListenerSubscription = add(SensorType.GYROSCOPE, intervalMs, { it.toAxisReading() }, onReading)

  override fun addMagnetometerListener(
    intervalMs: Double,
    onReading: Callback<(reading: AxisReading) -> Unit>,
    onError: Callback<(message: String) -> Unit>
  ): ListenerSubscription = add(SensorType.MAGNETOMETER, intervalMs, { it.toAxisReading() }, onReading)

  override fun addBarometerListener(
    intervalMs: Double,
    onReading: Callback<(reading: BarometerReading) -> Unit>,
    onError: Callback<(message: String) -> Unit>
  ): ListenerSubscription {
    // Relative altitude is measured from this listener's first reading, as
    // iOS measures it from when updates start.
    var referencePressure: Float? = null
    return add(SensorType.BAROMETER, intervalMs, { event ->
      val reference = referencePressure ?: event.values[0].also { referencePressure = it }
      event.toBarometerReading(reference)
    }, onReading)
  }

  override fun addDeviceMotionListener(
    intervalMs: Double,
    onReading: Callback<(reading: DeviceMotionReading) -> Unit>,
    onError: Callback<(message: String) -> Unit>
  ): ListenerSubscription {
    val fusion = DeviceMotionFusion()
    return add(SensorType.DEVICE_MOTION, intervalMs, fusion::read, onReading)
  }

  // `onError` goes unused here: a SensorManager listener can't fail once
  // registered, and registering throws instead.
  private fun <Reading> add(
    sensor: SensorType,
    intervalMs: Double,
    read: (SensorEvent) -> Reading?,
    onReading: Callback<(reading: Reading) -> Unit>
  ): ListenerSubscription {
    require(!intervalMs.isNaN() && !intervalMs.isInfinite()) { "The update interval must be a number of milliseconds." }
    val manager = manager
    val sensors = sensor.androidTypes.map {
      manager.getDefaultSensor(it) ?: throw IllegalStateException("This device has no ${sensor.displayName}.")
    }
    AppForeground.watch(context as Application)
    val feed = SensorFeed(manager, sensors, maxOf(intervalMs, 10.0), sensorHandler, read) { onReading.callAndForget(it) }
    feed.start()
    val remove: Callback<() -> Unit> = Callback.native {
      feed.stop()
      Unit
    }
    return ListenerSubscription(remove)
  }

  companion object : HybridSensorsSpec.Companion {
    override fun constructor() = HybridSensors()

    /** Sensor events arrive here rather than on the main Looper, which draws the UI. */
    private val sensorHandler: Handler by lazy {
      Handler(HandlerThread("app.sensors").apply { start() }.looper)
    }
  }
}
