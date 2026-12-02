// The device's motion sensors as Effect UI Subscriptions and Commands.
// nitro-ui 0.3.0 has no sensor API, so the native side is the app-local
// module in Modules/Sensors: CoreMotion on iOS, SensorManager on Android,
// modelled on expo-sensors.
//
// Each sensor is a Subscription that runs the sensor while a component asks
// for it and stops it when the component stops asking: `onAccelerometer`,
// `onGyroscope`, `onMagnetometer`, `onBarometer` and `onDeviceMotion`. When
// the device has no such sensor (the iOS simulator has none) the
// Subscription sends `onError` with `SensorUnavailable` once and ends, so a
// component shows that instead of waiting for readings. `IsAvailable` asks
// up front. Only the iOS barometer needs a permission (Motion & Fitness):
// `GetPermissions` / `RequestPermissions`.
import { Command, Subscription } from "@effect/ui"
import { type ListenerSubscription, Sensors as NativeSensors } from "app-sensors"
import { Effect, Layer, Queue, Result, Schema, Stream } from "effect"
import * as Permission from "./Permission"

export const SensorType = Schema.Literals(["accelerometer", "gyroscope", "magnetometer", "barometer", "device-motion"])
export type SensorType = typeof SensorType.Type

/**
 * One accelerometer (g), gyroscope (rad/s) or magnetometer (µT) reading, on
 * the device's x (right), y (up) and z (out of the screen) axes. Lying face
 * up, the accelerometer reads z ≈ -1 on both platforms.
 */
export const AxisReading = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  z: Schema.Number,
  /** Seconds since the device booted, when the sensor measured it. */
  timestamp: Schema.Number
})
export type AxisReading = typeof AxisReading.Type

export const BarometerReading = Schema.Struct({
  /** Air pressure, in hPa. */
  pressure: Schema.Number,
  /** Metres above or below where the Subscription started. */
  relativeAltitude: Schema.Number,
  timestamp: Schema.Number
})
export type BarometerReading = typeof BarometerReading.Type

export const Vector3 = Schema.Struct({ x: Schema.Number, y: Schema.Number, z: Schema.Number })
export type Vector3 = typeof Vector3.Type

/** Angles about the z (`alpha`), x (`beta`) and y (`gamma`) axes, as in the W3C DeviceOrientation events. */
export const Rotation = Schema.Struct({ alpha: Schema.Number, beta: Schema.Number, gamma: Schema.Number })
export type Rotation = typeof Rotation.Type

/** The system's fusion of the accelerometer, gyroscope and magnetometer. */
export const DeviceMotionReading = Schema.Struct({
  /** What the person adds, gravity removed, in m/s². */
  acceleration: Vector3,
  /** Gravity alone, in m/s²: about (0, 0, -9.81) lying face up. */
  gravity: Vector3,
  accelerationIncludingGravity: Vector3,
  /** The attitude, in radians. `alpha` is the compass heading when the device has a magnetometer. */
  rotation: Rotation,
  /** In degrees per second. */
  rotationRate: Rotation,
  timestamp: Schema.Number
})
export type DeviceMotionReading = typeof DeviceMotionReading.Type

/** The device has no such sensor: the iOS simulator has none. */
export class SensorUnavailable extends Schema.TaggedError<SensorUnavailable>()("SensorUnavailable", {
  sensor: SensorType
}) {}

/** The sensor couldn't start or stopped: a denied permission, a system refusal. */
export class SensorFailed extends Schema.TaggedError<SensorFailed>()("SensorFailed", {
  sensor: Schema.UndefinedOr(SensorType),
  reason: Schema.String
}) {}

export type SensorError = SensorUnavailable | SensorFailed

let native: NativeSensors | undefined
const getNative = () => (native ??= new NativeSensors())

/** Whether the device has the sensor. Never fails: an error reads as unavailable. */
export const isAvailable = (sensor: SensorType): Effect.Effect<boolean> =>
  Effect.sync(() => {
    try {
      return getNative().isAvailable(sensor)
    } catch {
      return false
    }
  })

const permission = (method: "getPermissions" | "requestPermissions") =>
  Effect.tryPromise({
    try: () => getNative()[method](),
    catch: (error) => new SensorFailed({ sensor: undefined, reason: nativeReason(method, error) })
  }).pipe(Effect.map(({ status, canAskAgain }) => Permission.fromNative(status, canAskAgain)))

/**
 * The Motion & Fitness permission the iOS barometer needs. The other
 * sensors need none, and Android needs none: it's always granted there.
 */
export const getPermissions: Effect.Effect<Permission.PermissionResponse, SensorFailed> = permission("getPermissions")
/** Shows iOS's Motion & Fitness prompt when it hasn't been answered yet. */
export const requestPermissions: Effect.Effect<Permission.PermissionResponse, SensorFailed> = permission("requestPermissions")

/** Whether the device has a sensor. */
export class IsAvailable extends Command.Service<IsAvailable>()("effect-ui-nitro/Sensors/IsAvailable", {
  args: { sensor: SensorType },
  success: Schema.Boolean
}) {
  static readonly layer = this.toLayer(({ sensor }) => isAvailable(sensor))
}

/** The Motion & Fitness permission (the iOS barometer's). */
export class GetPermissions extends Command.Service<GetPermissions>()("effect-ui-nitro/Sensors/GetPermissions", {
  success: Permission.PermissionResponse,
  error: SensorFailed
}) {
  static readonly layer = this.toLayer(() => getPermissions)
}

/** Asks for the Motion & Fitness permission when it hasn't been answered. */
export class RequestPermissions extends Command.Service<RequestPermissions>()(
  "effect-ui-nitro/Sensors/RequestPermissions",
  {
    success: Permission.PermissionResponse,
    error: SensorFailed
  }
) {
  static readonly layer = this.toLayer(() => requestPermissions)
}

/** Every sensor Command. */
export type Services = IsAvailable | GetPermissions | RequestPermissions

/** The live sensor Commands, on the native module. */
export const layer = Layer.mergeAll(IsAvailable.layer, GetPermissions.layer, RequestPermissions.layer)

/** How a sensor Subscription reports. */
export interface Options<Reading, Msg> {
  /**
   * The shortest time between readings, in milliseconds: 100 by default, and
   * at least 10. The iOS barometer reports about once a second regardless.
   */
  readonly intervalMs?: number
  readonly onReading: (reading: Reading) => Msg
  /**
   * Sent once when the sensor can't run, after which the Subscription ends:
   * `SensorUnavailable` when the device has none, `SensorFailed` otherwise.
   * Without it, a sensor that can't run sends nothing.
   */
  readonly onError?: (error: SensorError) => Msg
}

type Add<Reading> = (
  sensors: NativeSensors,
  intervalMs: number,
  onReading: (reading: Reading) => void,
  onError: (message: string) => void
) => ListenerSubscription

type Event<Reading> = { readonly reading: Reading } | { readonly error: SensorError }

const listen = <Reading, Msg>(
  sensor: SensorType,
  add: Add<Reading>,
  { intervalMs = 100, onError, onReading }: Options<Reading, Msg>
): Subscription.Subscription<Msg> =>
  Subscription.make(`effect-ui-nitro/sensors/${sensor}`, intervalMs, (interval) =>
    Stream.callback<Event<Reading>>(
      (queue) => {
        const fail = (error: SensorError) => {
          Queue.offerUnsafe(queue, { error })
          Queue.endUnsafe(queue)
        }
        return Effect.acquireRelease(
          Effect.sync((): ListenerSubscription | undefined => {
            // Checked here too, so the failure is the same with or without the sensor.
            if (!Number.isFinite(interval)) {
              fail(new SensorFailed({ sensor, reason: "The update interval must be a number of milliseconds." }))
              return undefined
            }
            const sensors = getNative()
            if (!sensors.isAvailable(sensor)) {
              fail(new SensorUnavailable({ sensor }))
              return undefined
            }
            try {
              return add(
                sensors,
                interval,
                (reading) => Queue.offerUnsafe(queue, { reading }),
                (message) => fail(new SensorFailed({ sensor, reason: message }))
              )
            } catch (error) {
              fail(new SensorFailed({ sensor, reason: nativeReason(addMethods[sensor], error) }))
              return undefined
            }
          }),
          // Removing the listener stops the sensor when it was the last one.
          (subscription) => Effect.sync(() => subscription?.remove())
        )
      },
      // Readings can outpace rendering: keep the latest few, not a backlog.
      { bufferSize: 8, strategy: "sliding" }
    ).pipe(
      Stream.filterMap((event) =>
        "reading" in event
          ? Result.succeed(onReading(event.reading))
          : onError
          ? Result.succeed(onError(event.error))
          : Result.failVoid
      )
    ))

const addMethods: { readonly [K in SensorType]: string } = {
  accelerometer: "addAccelerometerListener",
  gyroscope: "addGyroscopeListener",
  magnetometer: "addMagnetometerListener",
  barometer: "addBarometerListener",
  "device-motion": "addDeviceMotionListener"
}

/**
 * Acceleration in g, gravity included, while subscribed.
 *
 * ```ts
 * subscriptions: ({ model }) => [
 *   model.isListening && Sensors.onAccelerometer({
 *     intervalMs: 100,
 *     onReading: (reading) => Message.GotReading({ reading }),
 *     onError: (error) => Message.FailedSensor({ reason: error._tag })
 *   })
 * ]
 * ```
 */
export const onAccelerometer = <Msg>(options: Options<AxisReading, Msg>) =>
  listen<AxisReading, Msg>("accelerometer", (s, i, r, e) => s.addAccelerometerListener(i, r, e), options)

/** Rotation rate in radians per second, while subscribed. */
export const onGyroscope = <Msg>(options: Options<AxisReading, Msg>) =>
  listen<AxisReading, Msg>("gyroscope", (s, i, r, e) => s.addGyroscopeListener(i, r, e), options)

/** The calibrated magnetic field in microteslas, while subscribed. */
export const onMagnetometer = <Msg>(options: Options<AxisReading, Msg>) =>
  listen<AxisReading, Msg>("magnetometer", (s, i, r, e) => s.addMagnetometerListener(i, r, e), options)

/**
 * Air pressure and the altitude change since the Subscription started. On
 * iOS it needs the Motion & Fitness permission: the first Subscription
 * prompts, and a denial ends it with `SensorFailed`.
 */
export const onBarometer = <Msg>(options: Options<BarometerReading, Msg>) =>
  listen<BarometerReading, Msg>("barometer", (s, i, r, e) => s.addBarometerListener(i, r, e), options)

/** Attitude, rotation rate, gravity and user acceleration, fused by the system, while subscribed. */
export const onDeviceMotion = <Msg>(options: Options<DeviceMotionReading, Msg>) =>
  listen<DeviceMotionReading, Msg>("device-motion", (s, i, r, e) => s.addDeviceMotionListener(i, r, e), options)

/**
 * The native error's own message. Nitro prefixes it with the method
 * (`Sensors.addBarometerListener(...): `) on iOS, and on Android it's the
 * exception's whole description, its class name and stack trace included.
 */
const nativeReason = (method: string, error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  const firstLine = message.split("\n")[0]!
  return firstLine
    .replace(new RegExp(`^Sensors\\.${method}\\(\\.\\.\\.\\):\\s*`), "")
    .replace(/^[\w.$]+(Exception|Error):\s*/, "")
}
