// The screen orientation as Effect UI Commands and a Subscription. nitro-ui
// 0.3.0 has no orientation API, so the native side is the app-local module in
// Modules/ScreenOrientation, modelled on expo-screen-orientation.
//
// `Lock` and `Unlock` are Commands, `GetState` and `SupportsLock` read, and
// `onChange` is Expo's `addOrientationChangeListener`. The same actions are
// plain Effects too (`lock`, `unlock`, `getState`, `supportsLock`).
//
// The window's size isn't here: `NitroEnvironment.onWindowSize` already
// reports it, rotation included.
import { Command, Subscription } from "@effect/ui"
import { ScreenOrientation as NativeScreenOrientation, type OrientationState as NativeState } from "app-screenorientation"
import { Effect, Layer, Queue, Schema, Stream } from "effect"

/**
 * Which way the interface is turned, as Expo's `Orientation`. `landscapeLeft`
 * is the device turned clockwise from portrait, `landscapeRight` counter-clockwise.
 * `unknown` before the window is on screen.
 */
export const Orientation = Schema.Literals(["unknown", "portraitUp", "portraitDown", "landscapeLeft", "landscapeRight"])
export type Orientation = typeof Orientation.Type

/**
 * Which orientations the interface may turn to, as Expo's `OrientationLock`.
 * `default` is unlocked: the Info.plist's orientations on iOS, the system's
 * choice on Android. `other` (a lock set outside this module) and `unknown`
 * can be read back but not locked to.
 */
export const OrientationLock = Schema.Literals([
  "default",
  "all",
  "portrait",
  "portraitUp",
  "portraitDown",
  "landscape",
  "landscapeLeft",
  "landscapeRight",
  "other",
  "unknown"
])
export type OrientationLock = typeof OrientationLock.Type

/** The orientation and the lock in force, as Expo's `OrientationChangeEvent`. */
export const OrientationState = Schema.Struct({
  orientation: Orientation,
  lock: OrientationLock
})
export type OrientationState = typeof OrientationState.Type

/** `other` or `unknown`: values that read back but aren't locks, as Expo's `InvalidOrientationLockException`. */
export class InvalidLock extends Schema.TaggedError<InvalidLock>()("InvalidLock", {
  lock: OrientationLock
}) {}

/**
 * The lock can't take effect here, as Expo's `UnsupportedOrientationLockException`.
 * iOS: the Info.plist allows none of its orientations on this device (an
 * iPhone's `portraitDown`), or the iPad app can multitask. Android: a large
 * screen under Android 16.
 */
export class UnsupportedLock extends Schema.TaggedError<UnsupportedLock>()("UnsupportedLock", {
  lock: OrientationLock,
  reason: Schema.String
}) {}

/** Anything else: no screen yet (Android), or the app's delegates don't forward to the module (iOS). */
export class ScreenOrientationFailed extends Schema.TaggedError<ScreenOrientationFailed>()("ScreenOrientationFailed", {
  reason: Schema.String
}) {}

export const LockError = Schema.Union([InvalidLock, UnsupportedLock, ScreenOrientationFailed])
export type LockError = typeof LockError.Type

let native: NativeScreenOrientation | undefined
const getNative = () => (native ??= new NativeScreenOrientation())

const fromNative = ({ orientation, lock }: NativeState): OrientationState => ({ orientation, lock })

const call = <A>(
  method: string,
  run: (native: NativeScreenOrientation) => Promise<A>
): Effect.Effect<A, ScreenOrientationFailed> =>
  Effect.tryPromise({
    try: () => run(getNative()),
    catch: (error) => new ScreenOrientationFailed({ reason: nativeReason(method, error) })
  })

/** The current orientation and lock. */
export const getState = call("getState", (n) => n.getState()).pipe(Effect.map(fromNative))
/** Which way the interface is turned now. */
export const getOrientation = getState.pipe(Effect.map((state) => state.orientation))
/** The lock in force, `default` when unlocked. */
export const getLock = getState.pipe(Effect.map((state) => state.lock))

/** Whether `lock` can take effect on this device. `other` and `unknown` never can. */
export const supportsLock = (lock: OrientationLock) => call("supportsLock", (n) => n.supportsLock(lock))

/**
 * Allows only the orientations of `lock`, and turns the screen to one of them
 * when the current one isn't. Resolves once the lock is set; the rotation
 * follows, and `onChange` reports it.
 */
export const lock = (lock: OrientationLock): Effect.Effect<void, LockError> =>
  Effect.gen(function*() {
    if (lock === "other" || lock === "unknown") return yield* new InvalidLock({ lock })
    yield* call("lock", (n) => n.lock(lock)).pipe(
      // Native says why it refused; whether that's the device or something else, supportsLock tells.
      Effect.catch((failure) =>
        supportsLock(lock).pipe(
          Effect.flatMap((supported): Effect.Effect<never, LockError> =>
            Effect.fail(supported ? failure : new UnsupportedLock({ lock, reason: failure.reason }))
          )
        )
      )
    )
  })

/** Lifts the lock: `lock("default")`. */
export const unlock: Effect.Effect<void, LockError> = lock("default")

/** Locks the orientation. Fails with `InvalidLock`, `UnsupportedLock` or `ScreenOrientationFailed`. */
export class Lock extends Command.Service<Lock>()("effect-ui-nitro/ScreenOrientation/Lock", {
  args: { lock: OrientationLock },
  error: LockError
}) {
  static readonly layer = this.toLayer(({ lock: requested }) => lock(requested))
}

/** Lifts the lock, so the interface follows the device within the app's own orientations. */
export class Unlock extends Command.Service<Unlock>()("effect-ui-nitro/ScreenOrientation/Unlock", {
  error: LockError
}) {
  static readonly layer = this.toLayer(() => unlock)
}

/** Reads the orientation and the lock. */
export class GetState extends Command.Service<GetState>()("effect-ui-nitro/ScreenOrientation/GetState", {
  success: OrientationState,
  error: ScreenOrientationFailed
}) {
  static readonly layer = this.toLayer(() => getState)
}

/** Whether a lock can take effect on this device, as Expo's `supportsOrientationLockAsync`. */
export class SupportsLock extends Command.Service<SupportsLock>()("effect-ui-nitro/ScreenOrientation/SupportsLock", {
  args: { lock: OrientationLock },
  success: Schema.Boolean,
  error: ScreenOrientationFailed
}) {
  static readonly layer = this.toLayer(({ lock }) => supportsLock(lock))
}

/** Every screen orientation Command. */
export type Services = Lock | Unlock | GetState | SupportsLock

/** The live screen orientation Commands, on the native module. */
export const layer = Layer.mergeAll(Lock.layer, Unlock.layer, GetState.layer, SupportsLock.layer)

/**
 * Sends `handler(state)` with the current state when it starts, then each
 * time the orientation or the lock changes: Expo's `addOrientationChangeListener`.
 *
 * ```ts
 * subscriptions: () => [ScreenOrientation.onChange((state) => Message.ChangedOrientation({ state }))]
 * ```
 */
export const onChange = <Msg>(handler: (state: OrientationState) => Msg): Subscription.Subscription<Msg> =>
  Subscription.make(
    "effect-ui-nitro/screenOrientationChange",
    Stream.callback<OrientationState>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => getNative().addChangeListener((state) => Queue.offerUnsafe(queue, fromNative(state)))),
        (listener) => Effect.sync(() => listener.remove())
      ).pipe(
        // The current state after the listener is in place, so no change is missed.
        Effect.andThen(getState.pipe(Effect.tap((state) => Queue.offer(queue, state)), Effect.ignore))
      )
    ).pipe(Stream.map(handler))
  )

/**
 * The native error's own message. Nitro prefixes it with the method
 * (`ScreenOrientation.lock(...): `) on iOS, and on Android it's the
 * exception's whole description, its class name and stack trace included.
 */
const nativeReason = (method: string, error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  const firstLine = message.split("\n")[0]!
  return firstLine
    .replace(new RegExp(`^ScreenOrientation\\.${method}\\(\\.\\.\\.\\):\\s*`), "")
    .replace(/^[\w.$]+(Exception|Error):\s*/, "")
}
