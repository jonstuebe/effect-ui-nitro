/**
 * One accelerometer, gyroscope or magnetometer reading along the device's x
 * (right), y (up) and z (out of the screen) axes.
 */
export interface AxisReading {
  x: number
  y: number
  z: number
  /** Seconds since the device booted, when the sensor measured it. */
  timestamp: number
}
