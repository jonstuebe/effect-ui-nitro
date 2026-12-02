// App Tracking Transparency as Effect UI Commands. nitro-ui 0.3.0 has no
// tracking API, so the native side is the app-local module in
// Modules/TrackingTransparency, modelled on expo-tracking-transparency:
// `ATTrackingManager` and the IDFA on iOS, the Google advertising ID on
// Android, which has no tracking prompt.
//
// Each action is a `Command.Service`: components issue
// `TrackingTransparency.RequestPermissions.make()` and map the result with
// `Command.match`, the app provides `TrackingTransparency.layer` (NitroApp
// does), and a story or test can swap one in with `toLayer(...)`. The same
// actions are plain Effects too, for an analytics or ads service to check
// before it tracks.
import { Command } from "@effect/ui"
import { TrackingTransparency as NativeTracking } from "app-trackingtransparency"
import { Effect, Layer, Schema } from "effect"
import { fromNative, PermissionResponse } from "./Permission"

/**
 * Tracking couldn't be checked or requested: another request is open, the
 * app's Info.plist has no `NSUserTrackingUsageDescription` (iOS), or there's
 * no Google Play services to read the advertising ID from (Android).
 * A denial isn't a failure: it's a `PermissionResponse` with `granted: false`.
 */
export class TrackingFailed extends Schema.TaggedError<TrackingFailed>()("TrackingFailed", {
  reason: Schema.String
}) {}

let native: NativeTracking | undefined
const getNative = () => (native ??= new NativeTracking())

const call = <A>(method: string, run: (tracking: NativeTracking) => Promise<A>): Effect.Effect<A, TrackingFailed> =>
  Effect.tryPromise({
    try: () => run(getNative()),
    catch: (error) => new TrackingFailed({ reason: nativeReason(method, error) })
  })

/** What both platforms report when there's no ID to give. */
const noAdvertisingId = "00000000-0000-0000-0000-000000000000"

/**
 * Tracking permission, without prompting. On Android it's `granted`, unless
 * the person opted out of ad personalization: then `denied`, and only they
 * can change it, in Settings.
 */
export const getTrackingPermissions: Effect.Effect<PermissionResponse, TrackingFailed> = call(
  "getPermission",
  (t) => t.getPermission()
).pipe(Effect.map(({ status, canAskAgain }) => fromNative(status, canAskAgain)))

/**
 * On iOS, shows the tracking prompt while the state is undetermined, and
 * succeeds with the state after the person answers; at once, without a
 * prompt, once they have. The prompt waits for the app to be active. On
 * Android there's no prompt: the same as `getTrackingPermissions`.
 */
export const requestTrackingPermissions: Effect.Effect<PermissionResponse, TrackingFailed> = call(
  "requestPermission",
  (t) => t.requestPermission()
).pipe(Effect.map(({ status, canAskAgain }) => fromNative(status, canAskAgain)))

/**
 * The advertising identifier: the IDFA on iOS, the Google advertising ID on
 * Android. `null` when there's none to give: tracking isn't granted (iOS),
 * or the person opted out or deleted the ID (Android 12+).
 */
export const getAdvertisingId: Effect.Effect<string | null, TrackingFailed> = call(
  "getAdvertisingId",
  (t) => t.getAdvertisingId()
).pipe(Effect.map((id) => (id === noAdvertisingId ? null : id)))

/**
 * Whether the platform has a tracking prompt: true on iOS (14 and later,
 * which the app requires), false on Android. Expo's `isAvailable` is true on
 * both; the permission and advertising ID work on both here too.
 */
export const isAvailable: Effect.Effect<boolean> = Effect.sync(() => getNative().hasPrompt)

/** Reads tracking permission, without prompting. */
export class GetPermissions extends Command.Service<GetPermissions>()(
  "effect-ui-nitro/TrackingTransparency/GetPermissions",
  { success: PermissionResponse, error: TrackingFailed }
) {
  static readonly layer = this.toLayer(() => getTrackingPermissions)
}

/**
 * Asks to track, with the system prompt on iOS. One request runs at a time:
 * a second while one is open fails with `TrackingFailed`; check
 * `h.isRunning(TrackingTransparency.RequestPermissions)` to avoid issuing it.
 */
export class RequestPermissions extends Command.Service<RequestPermissions>()(
  "effect-ui-nitro/TrackingTransparency/RequestPermissions",
  { success: PermissionResponse, error: TrackingFailed }
) {
  static readonly layer = this.toLayer(() => requestTrackingPermissions)
}

/** Reads the advertising identifier; `null` when there's none to give. */
export class GetAdvertisingId extends Command.Service<GetAdvertisingId>()(
  "effect-ui-nitro/TrackingTransparency/GetAdvertisingId",
  { success: Schema.NullOr(Schema.String), error: TrackingFailed }
) {
  static readonly layer = this.toLayer(() => getAdvertisingId)
}

/** Every tracking Command. */
export type Services = GetPermissions | RequestPermissions | GetAdvertisingId

/** The live tracking Commands, on the native module. */
export const layer = Layer.mergeAll(GetPermissions.layer, RequestPermissions.layer, GetAdvertisingId.layer)

/**
 * The native error's own message. Nitro prefixes it with the method
 * (`TrackingTransparency.requestPermission(...): `) on iOS, and on Android
 * it's the exception's whole description, its class name and stack trace
 * included.
 */
const nativeReason = (method: string, error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  const firstLine = message.split("\n")[0]!
  return firstLine
    .replace(new RegExp(`^TrackingTransparency\\.${method}\\(\\.\\.\\.\\):\\s*`), "")
    .replace(/^[\w.$]+(Exception|Error):\s*/, "")
}
