package com.margelo.nitro.app.sensors

import android.hardware.Sensor

/** The Android sensors behind each sensor type; device motion needs all of its four. */
internal val SensorType.androidTypes: List<Int>
  get() = when (this) {
    SensorType.ACCELEROMETER -> listOf(Sensor.TYPE_ACCELEROMETER)
    SensorType.GYROSCOPE -> listOf(Sensor.TYPE_GYROSCOPE)
    SensorType.MAGNETOMETER -> listOf(Sensor.TYPE_MAGNETIC_FIELD)
    SensorType.BAROMETER -> listOf(Sensor.TYPE_PRESSURE)
    SensorType.DEVICE_MOTION -> DeviceMotionFusion.sensorTypes
  }

internal val SensorType.displayName: String
  get() = when (this) {
    SensorType.ACCELEROMETER -> "accelerometer"
    SensorType.GYROSCOPE -> "gyroscope"
    SensorType.MAGNETOMETER -> "magnetometer"
    SensorType.BAROMETER -> "barometer"
    SensorType.DEVICE_MOTION -> "device motion sensors"
  }
