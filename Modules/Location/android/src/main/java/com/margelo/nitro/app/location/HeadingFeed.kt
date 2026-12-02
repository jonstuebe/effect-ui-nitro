package com.margelo.nitro.app.location

import android.hardware.GeomagneticField
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import kotlin.math.abs

/**
 * The compass, from the accelerometer and magnetometer as expo-location
 * computes it. Sends when the heading moves by a degree or more, as iOS's
 * `headingFilter` of 1 does. `trueHeading` needs a location for the
 * magnetic declination, so it's left out without one.
 */
internal class HeadingFeed(
  private val manager: SensorManager,
  location: Location?,
  private val onHeading: (HeadingObject) -> Unit
) : SensorEventListener {
  private val accelerometer = manager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
  private val magnetometer = manager.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD)
  private var gravity: FloatArray? = null
  private var geomagnetic: FloatArray? = null
  private var accuracy = SensorManager.SENSOR_STATUS_UNRELIABLE
  private var lastSent: Double? = null
  private val declination: Float? = location?.let {
    GeomagneticField(it.latitude.toFloat(), it.longitude.toFloat(), it.altitude.toFloat(), System.currentTimeMillis()).declination
  }

  val isAvailable: Boolean get() = accelerometer != null && magnetometer != null

  fun start() {
    manager.registerListener(this, accelerometer, SensorManager.SENSOR_DELAY_UI)
    manager.registerListener(this, magnetometer, SensorManager.SENSOR_DELAY_UI)
  }

  fun stop() = manager.unregisterListener(this)

  override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) {
    if (sensor.type == Sensor.TYPE_MAGNETIC_FIELD) this.accuracy = accuracy
  }

  override fun onSensorChanged(event: SensorEvent) {
    when (event.sensor.type) {
      Sensor.TYPE_ACCELEROMETER -> gravity = event.values.clone()
      Sensor.TYPE_MAGNETIC_FIELD -> geomagnetic = event.values.clone()
    }
    val gravity = gravity ?: return
    val geomagnetic = geomagnetic ?: return
    val rotation = FloatArray(9)
    if (!SensorManager.getRotationMatrix(rotation, null, gravity, geomagnetic)) return
    val orientation = SensorManager.getOrientation(rotation, FloatArray(3))
    val magHeading = normalize(Math.toDegrees(orientation[0].toDouble()))
    val last = lastSent
    if (last != null && angleBetween(last, magHeading) < 1) return
    lastSent = magHeading
    onHeading(
      HeadingObject(
        trueHeading = declination?.let { normalize(magHeading + it) },
        magHeading = magHeading,
        accuracy = accuracy.coerceIn(0, 3).toDouble()
      )
    )
  }

  private fun normalize(degrees: Double) = (degrees % 360 + 360) % 360

  private fun angleBetween(a: Double, b: Double): Double {
    val difference = abs(a - b) % 360
    return if (difference > 180) 360 - difference else difference
  }
}
