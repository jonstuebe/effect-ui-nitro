// The device's location as Effect UI Commands and Subscriptions. nitro-ui
// 0.3.0 has no location API, so the native side is the app-local module in
// Modules/Location: Core Location on iOS, the framework LocationManager on
// Android (no Google Play Services), modelled on expo-location's foreground
// API.
//
// One-shot reads are Commands: `GetCurrentPosition`, `GetLastKnownPosition`,
// `HasServicesEnabled` and `ReverseGeocode`. Watching is a Subscription that
// runs while a component asks for it: `onPosition` and `onHeading`. Location
// needs the foreground location permission, which `RequestForegroundPermissions`
// asks for through the Permissions module; without it a read fails with
// `LocationPermissionDenied`.
import { Command, Subscription } from "@effect/ui"
import { type ListenerSubscription, Location as NativeLocation } from "app-location"
import { Effect, Layer, Queue, Result, Schema, Stream } from "effect"
import { PermissionResponse } from "./Permission"
import * as Permissions from "./Permissions"

/**
 * How precise a fix to ask for, after Expo's `Accuracy`: `lowest` (about
 * 3 km, the least power), `low` (1 km), `balanced` (100 m), `high` (10 m),
 * `highest` (the best the device can do) and `best-for-navigation`.
 */
export const Accuracy = Schema.Literals(["lowest", "low", "balanced", "high", "highest", "best-for-navigation"])
export type Accuracy = typeof Accuracy.Type

/** Where the device is. Fields the fix doesn't have are left out. */
export const LocationCoords = Schema.Struct({
  latitude: Schema.Number,
  longitude: Schema.Number,
  /** Metres above the WGS 84 ellipsoid. */
  altitude: Schema.optional(Schema.Number),
  /** The horizontal radius of uncertainty, in metres. */
  accuracy: Schema.optional(Schema.Number),
  /** The altitude's uncertainty, in metres. */
  altitudeAccuracy: Schema.optional(Schema.Number),
  /** The direction of travel, in degrees clockwise from true north. */
  heading: Schema.optional(Schema.Number),
  /** In metres per second. */
  speed: Schema.optional(Schema.Number)
})
export type LocationCoords = typeof LocationCoords.Type

/** One position fix. */
export const LocationObject = Schema.Struct({
  coords: LocationCoords,
  /** When the fix was taken, in milliseconds since the epoch. */
  timestamp: Schema.Number,
  /** Whether the system says it came from a simulator or mock provider. */
  mocked: Schema.Boolean
})
export type LocationObject = typeof LocationObject.Type

/** Which way the top of the device points. */
export const HeadingObject = Schema.Struct({
  /** Degrees clockwise from true north; left out until the device has a location. */
  trueHeading: Schema.optional(Schema.Number),
  /** Degrees clockwise from magnetic north. */
  magHeading: Schema.Number,
  /** 3 is high, 2 medium, 1 low and 0 unreliable: calibrate the compass. */
  accuracy: Schema.Number
})
export type HeadingObject = typeof HeadingObject.Type

/** A reverse-geocoded address. Fields the geocoder doesn't know are left out. */
export const GeocodedAddress = Schema.Struct({
  name: Schema.optional(Schema.String),
  streetNumber: Schema.optional(Schema.String),
  street: Schema.optional(Schema.String),
  /** A neighbourhood or borough. */
  district: Schema.optional(Schema.String),
  city: Schema.optional(Schema.String),
  /** A county. */
  subregion: Schema.optional(Schema.String),
  /** A state or province. */
  region: Schema.optional(Schema.String),
  postalCode: Schema.optional(Schema.String),
  country: Schema.optional(Schema.String),
  isoCountryCode: Schema.optional(Schema.String),
  /** An IANA time zone, such as `America/Phoenix`. iOS only. */
  timezone: Schema.optional(Schema.String),
  /** The whole address on one line. */
  formattedAddress: Schema.optional(Schema.String)
})
export type GeocodedAddress = typeof GeocodedAddress.Type

// Errors

/** The foreground location permission isn't granted: request it, or send the person to Settings. */
export class LocationPermissionDenied extends Schema.TaggedError<LocationPermissionDenied>()("LocationPermissionDenied", {
  reason: Schema.String
}) {}

/** Location services are off for the whole device. */
export class LocationServicesDisabled extends Schema.TaggedError<LocationServicesDisabled>()("LocationServicesDisabled", {
  reason: Schema.String
}) {}

/** No fix arrived within the timeout asked for. */
export class LocationTimeout extends Schema.TaggedError<LocationTimeout>()("LocationTimeout", {
  reason: Schema.String
}) {}

/** The device couldn't work out where it is, or has no compass or geocoder. */
export class LocationUnavailable extends Schema.TaggedError<LocationUnavailable>()("LocationUnavailable", {
  reason: Schema.String
}) {}

/** Anything else: an invalid argument, the geocoder unreachable... */
export class LocationFailed extends Schema.TaggedError<LocationFailed>()("LocationFailed", {
  reason: Schema.String
}) {}

export const LocationError = Schema.Union([
  LocationPermissionDenied,
  LocationServicesDisabled,
  LocationTimeout,
  LocationUnavailable,
  LocationFailed
])
export type LocationError = typeof LocationError.Type

const codes = {
  "permission-denied": LocationPermissionDenied,
  "services-disabled": LocationServicesDisabled,
  timeout: LocationTimeout,
  unavailable: LocationUnavailable,
  failed: LocationFailed
} as const

/**
 * The native modules start each failure with `[code]`. Nitro puts the
 * method in front of it on iOS, and the exception's class name and stack
 * trace around it on Android, so look for it in the first line.
 */
const fromNative = (error: unknown): LocationError => {
  const firstLine = (error instanceof Error ? error.message : String(error)).split("\n")[0]!
  const match = /\[(permission-denied|services-disabled|timeout|unavailable|failed)\]\s*(.*)$/.exec(firstLine)
  if (!match) return new LocationFailed({ reason: firstLine })
  return new codes[match[1] as keyof typeof codes]({ reason: match[2]! })
}

// Native

let native: NativeLocation | undefined
const getNative = () => (native ??= new NativeLocation())

const call = <A>(run: (location: NativeLocation) => Promise<A>): Effect.Effect<A, LocationError> =>
  Effect.tryPromise({ try: () => run(getNative()), catch: fromNative })

// Effects

/** Whether location services are on for the device. Never fails: an error reads as off. */
export const hasServicesEnabled: Effect.Effect<boolean> = call((l) => l.hasServicesEnabled()).pipe(
  Effect.orElseSucceed(() => false)
)

export interface CurrentPositionOptions {
  /** `balanced` by default. */
  readonly accuracy?: Accuracy
  /**
   * Fail with `LocationTimeout` when no fix arrives within this many
   * milliseconds. Without one the system's own limit applies: Android gives
   * up after about 30 s with `LocationUnavailable`.
   */
  readonly timeoutMs?: number
}

/** A fresh fix. Can take seconds, more at `highest` accuracy or indoors. */
export const getCurrentPosition = (
  { accuracy = "balanced", timeoutMs }: CurrentPositionOptions = {}
): Effect.Effect<LocationObject, LocationError> => call((l) => l.getCurrentPosition(accuracy, timeoutMs))

export interface LastKnownPositionOptions {
  /** Ignore a fix older than this many milliseconds. */
  readonly maxAgeMs?: number
  /** Ignore a fix less precise than this many metres. */
  readonly requiredAccuracy?: number
}

/**
 * The newest fix the system already has, at once and without using the
 * GPS, or `null` when it has none that fits the options. It may be stale.
 */
export const getLastKnownPosition = (
  { maxAgeMs, requiredAccuracy }: LastKnownPositionOptions = {}
): Effect.Effect<LocationObject | null, LocationError> =>
  call((l) => l.getLastKnownPosition(maxAgeMs, requiredAccuracy)).pipe(Effect.map((location) => location ?? null))

/**
 * The addresses at a coordinate: `CLGeocoder` on iOS, `Geocoder` on
 * Android. Needs a network connection, and the platforms rate-limit it, so
 * don't call it for every fix. An empty array means nothing is there.
 */
export const reverseGeocode = (
  { latitude, longitude }: { readonly latitude: number; readonly longitude: number }
): Effect.Effect<ReadonlyArray<GeocodedAddress>, LocationError> =>
  call((l) => l.reverseGeocode(latitude, longitude))

/** The foreground location permission, through the Permissions module. */
export const getForegroundPermissions: Effect.Effect<PermissionResponse, Permissions.PermissionFailed> = Permissions.get(
  "location-foreground"
)

/**
 * Asks for foreground location. `limited` means approximate location: reads
 * still work, with fixes a few kilometres wide.
 */
export const requestForegroundPermissions: Effect.Effect<PermissionResponse, Permissions.PermissionFailed> = Permissions
  .request("location-foreground")

// Commands

/** Whether location services are on for the device. */
export class HasServicesEnabled extends Command.Service<HasServicesEnabled>()("effect-ui-nitro/Location/HasServicesEnabled", {
  success: Schema.Boolean
}) {
  static readonly layer = this.toLayer(() => hasServicesEnabled)
}

/** A fresh fix, at an accuracy and within an optional timeout. */
export class GetCurrentPosition extends Command.Service<GetCurrentPosition>()("effect-ui-nitro/Location/GetCurrentPosition", {
  args: { accuracy: Schema.optional(Accuracy), timeoutMs: Schema.optional(Schema.Number) },
  success: LocationObject,
  error: LocationError
}) {
  static readonly layer = this.toLayer((options) => getCurrentPosition(options))
}

/** The newest fix the system already has, or `null`. */
export class GetLastKnownPosition extends Command.Service<GetLastKnownPosition>()(
  "effect-ui-nitro/Location/GetLastKnownPosition",
  {
    args: { maxAgeMs: Schema.optional(Schema.Number), requiredAccuracy: Schema.optional(Schema.Number) },
    success: Schema.NullOr(LocationObject),
    error: LocationError
  }
) {
  static readonly layer = this.toLayer((options) => getLastKnownPosition(options))
}

/** The addresses at a coordinate. */
export class ReverseGeocode extends Command.Service<ReverseGeocode>()("effect-ui-nitro/Location/ReverseGeocode", {
  args: { latitude: Schema.Number, longitude: Schema.Number },
  success: Schema.Array(GeocodedAddress),
  error: LocationError
}) {
  static readonly layer = this.toLayer((coordinate) => reverseGeocode(coordinate))
}

/** The foreground location permission, without prompting. */
export class GetForegroundPermissions extends Command.Service<GetForegroundPermissions>()(
  "effect-ui-nitro/Location/GetForegroundPermissions",
  { success: PermissionResponse, error: Permissions.PermissionFailed }
) {
  static readonly layer = this.toLayer(() => getForegroundPermissions)
}

/** Asks for the foreground location permission when it hasn't been answered. */
export class RequestForegroundPermissions extends Command.Service<RequestForegroundPermissions>()(
  "effect-ui-nitro/Location/RequestForegroundPermissions",
  { success: PermissionResponse, error: Permissions.PermissionFailed }
) {
  static readonly layer = this.toLayer(() => requestForegroundPermissions)
}

/** Every location Command. */
export type Services =
  | HasServicesEnabled
  | GetCurrentPosition
  | GetLastKnownPosition
  | ReverseGeocode
  | GetForegroundPermissions
  | RequestForegroundPermissions

/** The live location Commands, on the native module. */
export const layer = Layer.mergeAll(
  HasServicesEnabled.layer,
  GetCurrentPosition.layer,
  GetLastKnownPosition.layer,
  ReverseGeocode.layer,
  GetForegroundPermissions.layer,
  RequestForegroundPermissions.layer
)

// Subscriptions

type Event<A> = { readonly value: A } | { readonly error: LocationError }

/** A native listener as a Stream that ends after its first error. */
const listen = <A, Msg>(
  add: (location: NativeLocation, onValue: (value: A) => void, onError: (message: string) => void) => ListenerSubscription,
  onValue: (value: A) => Msg,
  onError: ((error: LocationError) => Msg) | undefined
): Stream.Stream<Msg> =>
  Stream.callback<Event<A>>(
    (queue) => {
      const fail = (error: LocationError) => {
        Queue.offerUnsafe(queue, { error })
        Queue.endUnsafe(queue)
      }
      return Effect.acquireRelease(
        Effect.sync((): ListenerSubscription | undefined => {
          try {
            return add(getNative(), (value) => Queue.offerUnsafe(queue, { value }), (message) => fail(fromNative(message)))
          } catch (error) {
            fail(fromNative(error))
            return undefined
          }
        }),
        (subscription) => Effect.sync(() => subscription?.remove())
      )
    },
    // Fixes can outpace rendering: keep the latest few, not a backlog.
    { bufferSize: 8, strategy: "sliding" }
  ).pipe(
    Stream.filterMap((event) =>
      "value" in event
        ? Result.succeed(onValue(event.value))
        : onError
        ? Result.succeed(onError(event.error))
        : Result.failVoid
    )
  )

export interface PositionOptions<Msg> {
  /** `balanced` by default. */
  readonly accuracy?: Accuracy
  /** The shortest time between fixes, in milliseconds: 1000 by default. */
  readonly timeIntervalMs?: number
  /** Send a fix only once the device has moved this many metres: 0 (every fix) by default. */
  readonly distanceInterval?: number
  readonly onPosition: (location: LocationObject) => Msg
  /**
   * Sent once when watching can't start or stops (the permission isn't
   * granted, location services are off or get turned off), after which the
   * Subscription ends. Without it, a watch that can't run sends nothing.
   */
  readonly onError?: (error: LocationError) => Msg
}

/**
 * Fixes as the device moves, while subscribed. Changing the accuracy or an
 * interval is a new Subscription key, so watching restarts with it.
 *
 * ```ts
 * subscriptions: ({ model }) => [
 *   model.isTracking && Location.onPosition({
 *     accuracy: "high",
 *     distanceInterval: 10,
 *     onPosition: ({ coords }) => Message.Moved({ latitude: coords.latitude, longitude: coords.longitude }),
 *     onError: (error) => Message.TrackingFailed({ reason: error.reason })
 *   })
 * ]
 * ```
 */
export const onPosition = <Msg>(
  { accuracy = "balanced", distanceInterval = 0, onError, onPosition, timeIntervalMs = 1000 }: PositionOptions<Msg>
): Subscription.Subscription<Msg> =>
  Subscription.make(
    "effect-ui-nitro/location/position",
    [accuracy, timeIntervalMs, distanceInterval],
    ([accuracy, timeIntervalMs, distanceInterval]) =>
      listen<LocationObject, Msg>(
        (l, onValue, onFailure) => l.addPositionListener(accuracy, timeIntervalMs, distanceInterval, onValue, onFailure),
        onPosition,
        onError
      )
  )

export interface HeadingOptions<Msg> {
  readonly onHeading: (heading: HeadingObject) => Msg
  /**
   * Sent once when the device has no compass (`LocationUnavailable`: the iOS
   * simulator has none), after which the Subscription ends.
   */
  readonly onError?: (error: LocationError) => Msg
}

/**
 * The compass heading while subscribed, each time it moves by a degree or
 * more. Needs no permission, but `trueHeading` needs a location fix, so it's
 * left out until location is granted and the device has one.
 */
export const onHeading = <Msg>({ onError, onHeading }: HeadingOptions<Msg>): Subscription.Subscription<Msg> =>
  Subscription.make(
    "effect-ui-nitro/location/heading",
    listen<HeadingObject, Msg>((l, onValue, onFailure) => l.addHeadingListener(onValue, onFailure), onHeading, onError)
  )
