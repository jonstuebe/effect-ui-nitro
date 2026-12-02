import { Android, iOS, type HybridObject } from 'nitro-core'
import type { AxisReading } from './types/AxisReading'
import type { BarometerReading } from './types/BarometerReading'
import type { DeviceMotionReading } from './types/DeviceMotionReading'
import type { ListenerSubscription } from './types/ListenerSubscription'
import type { MotionPermission } from './types/MotionPermission'
import type { SensorType } from './types/SensorType'

export * from '#nitro/Sensors'

/**
 * The device's motion and environment sensors: CoreMotion on iOS,
 * `SensorManager` on Android. nitro-ui 0.3.0 has no sensor API. Modelled on
 * `expo-sensors`, without the pedometer and light sensor.
 *
 * Each `add…Listener` starts its sensor for that listener and throws when the
 * device has no such sensor (the iOS simulator has none). Readings arrive at
 * most once per `intervalMs`, which is clamped to at least 10 ms. Removing
 * the last listener of a sensor stops it. Android readings are negated where
 * needed so both platforms agree: a device lying face up reads z ≈ -1 g.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridSensors' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridSensors' } })
export declare class Sensors extends HybridObject {
  public constructor()

  /** Whether the device has the sensor. Cheap: reads the hardware list. */
  isAvailable(sensor: SensorType): boolean

  /**
   * The Motion & Fitness permission, which only the iOS barometer needs.
   * Android needs none for these sensors, so it's always granted there.
   */
  getPermissions(): Promise<MotionPermission>
  /** Shows the Motion & Fitness prompt on iOS when it hasn't been answered. */
  requestPermissions(): Promise<MotionPermission>

  /** Acceleration in g, gravity included. */
  addAccelerometerListener(
    intervalMs: number,
    onReading: (reading: AxisReading) => void,
    onError: (message: string) => void
  ): ListenerSubscription
  /** Rotation rate in radians per second. */
  addGyroscopeListener(
    intervalMs: number,
    onReading: (reading: AxisReading) => void,
    onError: (message: string) => void
  ): ListenerSubscription
  /** The calibrated magnetic field in microteslas. */
  addMagnetometerListener(
    intervalMs: number,
    onReading: (reading: AxisReading) => void,
    onError: (message: string) => void
  ): ListenerSubscription
  /**
   * Air pressure and relative altitude. iOS sends a reading about once a
   * second whatever the interval, and calls `onError` when the Motion &
   * Fitness permission is denied.
   */
  addBarometerListener(
    intervalMs: number,
    onReading: (reading: BarometerReading) => void,
    onError: (message: string) => void
  ): ListenerSubscription
  /** Attitude, rotation rate, gravity and user acceleration, fused. */
  addDeviceMotionListener(
    intervalMs: number,
    onReading: (reading: DeviceMotionReading) => void,
    onError: (message: string) => void
  ): ListenerSubscription
}
