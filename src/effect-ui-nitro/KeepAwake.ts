// Keeping the screen awake, as Effect UI Commands and Subscriptions. nitro-ui
// 0.3.0 has no keep-awake API, so the native side is the app-local module in
// Modules/KeepAwake, modelled on expo-keep-awake.
//
// The usual form is `KeepAwake.subscription(tag)`, Effect UI's `useKeepAwake`:
// return it from `subscriptions` while the Model wants the screen on, and its
// tag is released when it stops. `Activate` and `Deactivate` are Commands for
// a tag a component turns on and off itself, and the same actions are plain
// Effects too (`activate`, `deactivate`, `getState`).
//
// Several tags can be active at once; the screen stays awake while any is.
import { Command, Subscription } from "@effect/ui"
import { KeepAwake as NativeKeepAwake, type KeepAwakeState as NativeState } from "app-keepawake"
import { Effect, Layer, Queue, Schema, Stream } from "effect"

/** The tag used when none is given, as Expo's `ExpoKeepAwakeTag`. */
export const defaultTag = "effect-ui-nitro/KeepAwake/default"

/** Which tags are keeping the screen awake, and whether the platform says it is. */
export const KeepAwakeState = Schema.Struct({
  /** The active tags, in the order they were activated. */
  tags: Schema.Array(Schema.String),
  /**
   * Read back from the platform: `UIApplication.isIdleTimerDisabled` on iOS,
   * `FLAG_KEEP_SCREEN_ON` on the Activity's window on Android.
   */
  activated: Schema.Boolean
})
export type KeepAwakeState = typeof KeepAwakeState.Type

/** Keep-awake couldn't change: an empty tag, a tag that isn't active, or no screen (Android). */
export class KeepAwakeFailed extends Schema.TaggedError<KeepAwakeFailed>()("KeepAwakeFailed", {
  reason: Schema.String
}) {}

let native: NativeKeepAwake | undefined
const getNative = () => (native ??= new NativeKeepAwake())

const fromNative = ({ tags, activated }: NativeState): KeepAwakeState => ({ tags: [...tags], activated })

const call = <A>(method: string, run: (keepAwake: NativeKeepAwake) => Promise<A>): Effect.Effect<A, KeepAwakeFailed> =>
  Effect.tryPromise({
    try: () => run(getNative()),
    catch: (error) => new KeepAwakeFailed({ reason: nativeReason(method, error) })
  })

/** Keeps the screen awake until `tag` is deactivated. Activating an active tag does nothing. */
export const activate = (tag: string = defaultTag) => call("activate", (k) => k.activate(tag))
/** Releases `tag`. Fails when it isn't active. */
export const deactivate = (tag: string = defaultTag) => call("deactivate", (k) => k.deactivate(tag))
/** The active tags, and the platform's flag read back. */
export const getState = call("getState", (k) => k.getState()).pipe(Effect.map(fromNative))
/** Whether keep-awake works here: always on iOS and Android, as in Expo. */
export const isAvailable: Effect.Effect<boolean> = Effect.succeed(true)

/** Keeps the screen awake until the tag is deactivated. Without a tag, uses `defaultTag`. */
export class Activate extends Command.Service<Activate>()("effect-ui-nitro/KeepAwake/Activate", {
  args: { tag: Schema.optional(Schema.String) },
  error: KeepAwakeFailed
}) {
  static readonly layer = this.toLayer(({ tag }) => activate(tag))
}

/** Releases a tag. Fails with `KeepAwakeFailed` when it isn't active. Without a tag, uses `defaultTag`. */
export class Deactivate extends Command.Service<Deactivate>()("effect-ui-nitro/KeepAwake/Deactivate", {
  args: { tag: Schema.optional(Schema.String) },
  error: KeepAwakeFailed
}) {
  static readonly layer = this.toLayer(({ tag }) => deactivate(tag))
}

/** Reads the active tags and the platform's flag. */
export class GetState extends Command.Service<GetState>()("effect-ui-nitro/KeepAwake/GetState", {
  success: KeepAwakeState,
  error: KeepAwakeFailed
}) {
  static readonly layer = this.toLayer(() => getState)
}

/** Every keep-awake Command. */
export type Services = Activate | Deactivate | GetState

/** The live keep-awake Commands, on the native module. */
export const layer = Layer.mergeAll(Activate.layer, Deactivate.layer, GetState.layer)

/**
 * Keeps the screen awake for exactly as long as the Subscription runs, under
 * `tag`, and releases the tag when it stops: Expo's `useKeepAwake`. It sends
 * no messages. Return it from `subscriptions` while the Model wants the screen on:
 *
 * ```ts
 * subscriptions: ($) => [$.model.playing && KeepAwake.subscription("player")]
 * ```
 *
 * Give each place its own tag: tags are shared, so a `Deactivate` of the same
 * tag releases it under the Subscription. A failure to activate is logged.
 */
export const subscription = (tag: string = defaultTag): Subscription.Subscription<never> =>
  Subscription.make("effect-ui-nitro/keepAwake", tag, (tag) =>
    Stream.unwrap(
      Effect.acquireRelease(
        activate(tag).pipe(Effect.tapError(Effect.logWarning), Effect.ignore),
        // Already released by a Deactivate of the same tag, or never activated.
        () => Effect.ignore(deactivate(tag))
      ).pipe(Effect.as(Stream.never))
    ))

/**
 * Sends `handler(state)` with the current state when it starts, then each
 * time a tag is activated or released, by a Command or a Subscription.
 *
 * ```ts
 * subscriptions: () => [KeepAwake.onChange((state) => Message.ChangedKeepAwake({ state }))]
 * ```
 */
export const onChange = <Msg>(handler: (state: KeepAwakeState) => Msg): Subscription.Subscription<Msg> =>
  Subscription.make(
    "effect-ui-nitro/keepAwakeChange",
    Stream.callback<KeepAwakeState>((queue) =>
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
 * (`KeepAwake.deactivate(...): `) on iOS, and on Android it's the exception's
 * whole description, its class name and stack trace included.
 */
const nativeReason = (method: string, error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  const firstLine = message.split("\n")[0]!
  return firstLine
    .replace(new RegExp(`^KeepAwake\\.${method}\\(\\.\\.\\.\\):\\s*`), "")
    .replace(/^[\w.$]+(Exception|Error):\s*/, "")
}
