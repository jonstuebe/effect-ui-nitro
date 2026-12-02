package com.margelo.nitro.app.sensors

import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorManager

/**
 * Builds device motion readings from the system's fused sensors, as
 * expo-sensors does: linear acceleration, gravity, the rotation vector and
 * the gyroscope. A reading is ready once each has reported.
 *
 * Android's acceleration and gravity point the other way from CoreMotion's,
 * so they're negated: lying face up, gravity reads (0, 0, -9.81) on both.
 */
internal class DeviceMotionFusion {
  private var acceleration: Vector3? = null
  private var gravity: Vector3? = null
  private var rotation: Rotation? = null
  private var rotationRate: Rotation? = null
  private val rotationMatrix = FloatArray(9)
  private val orientation = FloatArray(3)

  fun read(event: SensorEvent): DeviceMotionReading? {
    val values = event.values
    when (event.sensor.type) {
      Sensor.TYPE_LINEAR_ACCELERATION -> acceleration = Vector3(-values[0].toDouble(), -values[1].toDouble(), -values[2].toDouble())
      Sensor.TYPE_GRAVITY -> gravity = Vector3(-values[0].toDouble(), -values[1].toDouble(), -values[2].toDouble())
      Sensor.TYPE_ROTATION_VECTOR -> {
        SensorManager.getRotationMatrixFromVector(rotationMatrix, values)
        SensorManager.getOrientation(rotationMatrix, orientation)
        // getOrientation's azimuth and pitch turn the other way from CoreMotion's yaw and pitch.
        rotation = Rotation(-orientation[0].toDouble(), -orientation[1].toDouble(), orientation[2].toDouble())
      }
      Sensor.TYPE_GYROSCOPE -> rotationRate = Rotation(
        Math.toDegrees(values[2].toDouble()),
        Math.toDegrees(values[0].toDouble()),
        Math.toDegrees(values[1].toDouble())
      )
    }
    val acceleration = acceleration ?: return null
    val gravity = gravity ?: return null
    return DeviceMotionReading(
      acceleration,
      gravity,
      Vector3(acceleration.x + gravity.x, acceleration.y + gravity.y, acceleration.z + gravity.z),
      rotation ?: return null,
      rotationRate ?: return null,
      event.timestamp.secondsSinceBoot
    )
  }

  companion object {
    val sensorTypes = listOf(
      Sensor.TYPE_LINEAR_ACCELERATION,
      Sensor.TYPE_GRAVITY,
      Sensor.TYPE_ROTATION_VECTOR,
      Sensor.TYPE_GYROSCOPE
    )
  }
}
