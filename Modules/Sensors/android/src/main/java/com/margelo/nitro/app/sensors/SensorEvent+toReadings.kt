package com.margelo.nitro.app.sensors

import android.hardware.SensorEvent
import android.hardware.SensorManager

/**
 * The accelerometer in g, negated to match CoreMotion: lying face up reads
 * z ≈ -1 on both platforms (expo-sensors leaves Android's +1).
 */
internal fun SensorEvent.toAccelerometerReading() = AxisReading(
  -values[0] / SensorManager.GRAVITY_EARTH.toDouble(),
  -values[1] / SensorManager.GRAVITY_EARTH.toDouble(),
  -values[2] / SensorManager.GRAVITY_EARTH.toDouble(),
  timestamp.secondsSinceBoot
)

/** Radians per second for the gyroscope, microteslas for the magnetometer: as iOS. */
internal fun SensorEvent.toAxisReading() =
  AxisReading(values[0].toDouble(), values[1].toDouble(), values[2].toDouble(), timestamp.secondsSinceBoot)

/** Pressure in hPa, and the altitude change since `referencePressure`. */
internal fun SensorEvent.toBarometerReading(referencePressure: Float) = BarometerReading(
  values[0].toDouble(),
  SensorManager.getAltitude(referencePressure, values[0]).toDouble(),
  timestamp.secondsSinceBoot
)
