// Runtime permissions as Effect UI Commands and a Subscription: one place to
// check and request each kind, returning the shared `PermissionResponse`.
// nitro-ui 0.3.0 has no permissions API, so the native side is the app-local
// module in Modules/Permissions, modelled on Expo's `getPermissionsAsync` /
// `requestPermissionsAsync` and react-native-permissions.
//
// Each action is a `Command.Service`: components issue
// `Permissions.Request.make({ kind: "camera" })` and map the result with
// `Command.match`, the app provides `Permissions.layer` (NitroApp does), and a
// story or test can swap one in with `toLayer(...)`. The same actions are
// plain Effects too (`get`, `request`, `openSettings`), so a capability that
// needs a permission (camera, location...) builds its own on them.
import { Command, Subscription } from "@effect/ui"
import { Permissions as NativePermissions } from "app-permissions"
import { Effect, Layer, Option, Queue, Schema, Stream } from "effect"
import { fromNative, PermissionResponse } from "./Permission"

/**
 * A permission to check or request.
 *
 * - `camera`, `microphone`: capture.
 * - `media-library`: read the photo library (and change it, on iOS).
 * - `media-library-write-only`: only add photos and videos. iOS asks for it
 *   separately; Android 10 and later need no permission, so it's granted.
 * - `location-foreground`: location while the app is in use.
 * - `location-background`: location at any time. Request
 *   `location-foreground` first; requesting this before fails.
 * - `notifications`: show notifications. Granted by default before Android 13.
 */
export const PermissionKind = Schema.Literals([
  "camera",
  "microphone",
  "media-library",
  "media-library-write-only",
  "location-foreground",
  "location-background",
  "notifications"
])
export type PermissionKind = typeof PermissionKind.Type

/**
 * The permission couldn't be checked or requested: another request is open,
 * no screen is showing, the app doesn't declare it (Info.plist,
 * AndroidManifest.xml), or `location-background` was requested first.
 * A denial isn't a failure: it's a `PermissionResponse` with `granted: false`.
 */
export class PermissionFailed extends Schema.TaggedError<PermissionFailed>()("PermissionFailed", {
  reason: Schema.String
}) {}

let native: NativePermissions | undefined
const getNative = () => (native ??= new NativePermissions())

const call = <A>(method: string, run: (permissions: NativePermissions) => Promise<A>): Effect.Effect<A, PermissionFailed> =>
  Effect.tryPromise({
    try: () => run(getNative()),
    catch: (error) => new PermissionFailed({ reason: nativeReason(method, error) })
  })

/** The permission's current state, without prompting. */
export const get = (kind: PermissionKind): Effect.Effect<PermissionResponse, PermissionFailed> =>
  call("getPermission", (p) => p.getPermission(kind)).pipe(
    Effect.map(({ status, canAskAgain }) => fromNative(status, canAskAgain))
  )

/**
 * Shows the system prompt when it can, and succeeds with the state after the
 * person answers; at once, without a prompt, when the system won't show one
 * (already answered, or `canAskAgain` is false).
 */
export const request = (kind: PermissionKind): Effect.Effect<PermissionResponse, PermissionFailed> =>
  call("requestPermission", (p) => p.requestPermission(kind)).pipe(
    Effect.map(({ status, canAskAgain }) => fromNative(status, canAskAgain))
  )

/** Opens this app's page in the system Settings, where the person can change a permission the app can't ask for again. */
export const openSettings: Effect.Effect<void, PermissionFailed> = call("openSettings", (p) => p.openSettings())

/** Reads a permission's state, without prompting. */
export class Get extends Command.Service<Get>()("effect-ui-nitro/Permissions/Get", {
  args: { kind: PermissionKind },
  success: PermissionResponse,
  error: PermissionFailed
}) {
  static readonly layer = this.toLayer(({ kind }) => get(kind))
}

/**
 * Asks for a permission. One request runs at a time: a second while one is
 * open fails with `PermissionFailed`; check `h.isRunning(Permissions.Request)`
 * to avoid issuing it.
 */
export class Request extends Command.Service<Request>()("effect-ui-nitro/Permissions/Request", {
  args: { kind: PermissionKind },
  success: PermissionResponse,
  error: PermissionFailed
}) {
  static readonly layer = this.toLayer(({ kind }) => request(kind))
}

/** Opens this app's page in the system Settings. */
export class OpenSettings extends Command.Service<OpenSettings>()("effect-ui-nitro/Permissions/OpenSettings", {
  success: Schema.Void,
  error: PermissionFailed
}) {
  static readonly layer = this.toLayer(() => openSettings)
}

/** Every permissions Command. */
export type Services = Get | Request | OpenSettings

/** The live permissions Commands, on the native module. */
export const layer = Layer.mergeAll(Get.layer, Request.layer, OpenSettings.layer)

const sameResponse = (a: PermissionResponse, b: PermissionResponse) =>
  a.status === b.status && a.canAskAgain === b.canAskAgain

/**
 * Sends `handler(response)` with the permission's state when it starts, and
 * again whenever it has changed by the time the app returns to the
 * foreground: people change permissions in Settings. A check that fails is
 * skipped.
 *
 * ```ts
 * subscriptions: () => [Permissions.onChange("camera", (response) => Message.GotCamera({ response }))]
 * ```
 */
export const onChange = <Msg>(
  kind: PermissionKind,
  handler: (response: PermissionResponse) => Msg
): Subscription.Subscription<Msg> =>
  Subscription.make(
    `effect-ui-nitro/permissionChange/${kind}`,
    Stream.callback<void>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          Queue.offerUnsafe(queue, undefined)
          return getNative().addForegroundListener(() => Queue.offerUnsafe(queue, undefined))
        }),
        (subscription) => Effect.sync(() => subscription.remove())
      ), { bufferSize: 1, strategy: "sliding" }).pipe(
        Stream.mapEffect(() => Effect.option(get(kind))),
        Stream.filter(Option.isSome),
        Stream.map(({ value }) => value),
        Stream.changesWith(sameResponse),
        Stream.map(handler)
      )
  )

/**
 * The native error's own message. Nitro prefixes it with the method
 * (`Permissions.requestPermission(...): `) on iOS, and on Android it's the
 * exception's whole description, its class name and stack trace included.
 */
const nativeReason = (method: string, error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  const firstLine = message.split("\n")[0]!
  return firstLine
    .replace(new RegExp(`^Permissions\\.${method}\\(\\.\\.\\.\\):\\s*`), "")
    .replace(/^[\w.$]+(Exception|Error):\s*/, "")
}
