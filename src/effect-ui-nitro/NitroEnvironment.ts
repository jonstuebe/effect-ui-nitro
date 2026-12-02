// The window's environment as Subscriptions: nitro-ui's `useSafeAreaInsets`,
// `useColorScheme` and the root view's size (`ViewController`'s
// `addOnSizeChangedListener`), ported from React hooks to keyed Streams.
//
// Each Subscription sends its handler's message once with the current value
// when it starts, then again on every change, so `update` keeps the value in
// the Model and `view` reads it from there. That's how Effect UI's own
// `HtmlSubscription.onMediaQuery` reports `prefers-color-scheme`.
//
// The source is the `Environment` reference, which `NitroApp.register`
// provides for each window from that window's `ViewController`. It is a
// `Context.Reference` with a fixed default (no insets, light, 0×0), as
// `HtmlSubscription.MediaQueries` is, so using these Subscriptions adds no
// requirement and a test or Story needs nothing to run them.
import { Subscription } from "@effect/ui"
import { Context, Effect, Queue, Schema, Stream } from "effect"
import {
  Appearance,
  type ColorSchemeName,
  type EdgeInsets,
  type ViewController
} from "nitro-ui-renderer"

export type { ColorSchemeName, EdgeInsets }

/** A view's size in points, as `ViewController.addOnSizeChangedListener` reports it. */
export type Size = Parameters<Parameters<ViewController["addOnSizeChangedListener"]>[0]>[0]

/** Schema of nitro-ui's `EdgeInsets`, for a Model field or a message payload. */
export const EdgeInsetsSchema = Schema.Struct({
  top: Schema.Number,
  right: Schema.Number,
  bottom: Schema.Number,
  left: Schema.Number
})

/** Schema of nitro-ui's `ColorSchemeName`. */
export const ColorSchemeSchema = Schema.Literals(["light", "dark"])

/** Schema of a window `Size`. */
export const SizeSchema = Schema.Struct({ width: Schema.Number, height: Schema.Number })

// The Schemas must decode to exactly nitro-ui's types, both ways.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
const schemasMatchNitro: [
  Same<typeof EdgeInsetsSchema.Type, EdgeInsets>,
  Same<typeof ColorSchemeSchema.Type, ColorSchemeName>,
  Same<typeof SizeSchema.Type, Size>
] = [true, true, true]
void schemasMatchNitro

/** A value native can read now and report changes of. */
export interface Source<A> {
  readonly get: () => A
  /** Calls `listener` on every change. Returns the function that stops it. */
  readonly listen: (listener: (value: A) => void) => () => void
}

/** Where the environment Subscriptions read from: one window's values. */
export interface Environment {
  readonly safeAreaInsets: Source<EdgeInsets>
  readonly colorScheme: Source<ColorSchemeName>
  readonly windowSize: Source<Size>
}

const constant = <A>(value: A): Source<A> => ({ get: () => value, listen: () => () => {} })

/** A fixed environment: no insets, light, 0×0, never changing. Tests and the default. */
export const fixed = (values: {
  readonly safeAreaInsets?: EdgeInsets | undefined
  readonly colorScheme?: ColorSchemeName | undefined
  readonly windowSize?: Size | undefined
} = {}): Environment => ({
  safeAreaInsets: constant(values.safeAreaInsets ?? { top: 0, right: 0, bottom: 0, left: 0 }),
  colorScheme: constant(values.colorScheme ?? "light"),
  windowSize: constant(values.windowSize ?? { width: 0, height: 0 })
})

/** The environment Subscriptions read. `NitroApp.register` provides one per window. */
export const Environment: Context.Reference<Environment> = Context.Reference<Environment>(
  "effect-ui-nitro/NitroEnvironment/Environment",
  { defaultValue: () => fixed() }
)

/** One window's environment, read from its `ViewController` and nitro-ui's `Appearance`. */
export const fromController = (controller: ViewController): Environment => ({
  safeAreaInsets: {
    get: () => controller.view.safeAreaInsets,
    listen: (listener) => controller.addOnSafeAreaInsetsChangedListener(listener).remove
  },
  colorScheme: {
    get: () => Appearance.getColorScheme(),
    listen: (listener) => Appearance.addOnColorSchemeChangedListener(listener).remove
  },
  windowSize: {
    get: () => {
      const { width, height } = controller.view.getFrame()
      return { width, height }
    },
    listen: (listener) => controller.addOnSizeChangedListener(listener).remove
  }
})

const sameInsets = (a: EdgeInsets, b: EdgeInsets) =>
  a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left
const sameSize = (a: Size, b: Size) => a.width === b.width && a.height === b.height

// The current value, then each change, skipping repeats (native can report
// an unchanged value, for instance on rotation the insets of an unchanged edge set).
const watch = <A>(
  pick: (environment: Environment) => Source<A>,
  same: (a: A, b: A) => boolean
): Stream.Stream<A> =>
  Stream.callback<A>((queue) =>
    Effect.gen(function*() {
      const source = pick(yield* Environment)
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          // Listen first so a change between the read and the listen isn't lost.
          const stop = source.listen((value) => Queue.offerUnsafe(queue, value))
          Queue.offerUnsafe(queue, source.get())
          return stop
        }),
        (stop) => Effect.sync(stop)
      )
    })
  ).pipe(Stream.changesWith(same))

/**
 * Sends `handler(insets)` with the window's safe-area insets, in points, on
 * start and whenever they change (rotation, a status bar that hides).
 *
 * ```ts
 * subscriptions: () => [NitroEnvironment.onSafeAreaInsets((insets) => Message.ChangedSafeArea({ insets }))]
 * ```
 */
export const onSafeAreaInsets = <Msg>(
  handler: (insets: EdgeInsets) => Msg
): Subscription.Subscription<Msg> =>
  Subscription.make(
    "effect-ui-nitro/safeAreaInsets",
    watch((e) => e.safeAreaInsets, sameInsets).pipe(Stream.map(handler))
  )

/** Sends `handler(scheme)` with `"light"` or `"dark"` on start and whenever the appearance changes. */
export const onColorScheme = <Msg>(
  handler: (colorScheme: ColorSchemeName) => Msg
): Subscription.Subscription<Msg> =>
  Subscription.make(
    "effect-ui-nitro/colorScheme",
    watch((e) => e.colorScheme, (a, b) => a === b).pipe(Stream.map(handler))
  )

/** Sends `handler(size)` with the window's root view size, in points, on start and whenever it changes. */
export const onWindowSize = <Msg>(
  handler: (size: Size) => Msg
): Subscription.Subscription<Msg> =>
  Subscription.make(
    "effect-ui-nitro/windowSize",
    watch((e) => e.windowSize, sameSize).pipe(Stream.map(handler))
  )
