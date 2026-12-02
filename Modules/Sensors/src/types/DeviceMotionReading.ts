import type { Rotation } from './Rotation'
import type { Vector3 } from './Vector3'

/**
 * The accelerometer, gyroscope and magnetometer fused by the system: the
 * device's attitude, and its acceleration split into gravity and what the
 * person adds.
 */
export interface DeviceMotionReading {
  /** The acceleration the person gives the device, gravity removed, in m/s². */
  acceleration: Vector3
  /** Gravity alone, in m/s²: about (0, 0, -9.81) lying face up. */
  gravity: Vector3
  /** `acceleration` plus `gravity`, in m/s². */
  accelerationIncludingGravity: Vector3
  /** The device's attitude, in radians. */
  rotation: Rotation
  /** How fast the attitude changes, in degrees per second. */
  rotationRate: Rotation
  /** Seconds since the device booted, when the sensors measured it. */
  timestamp: number
}
