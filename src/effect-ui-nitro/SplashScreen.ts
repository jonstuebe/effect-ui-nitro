// Keeping the launch screen up until the app is ready, as Effect UI Commands.
// Modelled on expo-splash-screen: `preventAutoHideAsync` is an option on the
// app runner, and `hideAsync` with `setOptions({ fade, duration })` is the
// `Hide` Command.
//
// nitro-ui 0.3.0's `Window.showSplashScreen` / `hideSplashScreen` hold the
// splash: on iOS an overlay of the launch storyboard over the window, on
// Android NitroActivity's AndroidX SplashScreen keep-on-screen condition. The
// app-local module in Modules/SplashScreen adds the fade, which nitro-ui
// doesn't have.
//
// An app that does nothing keeps today's behaviour: the splash goes at first
// render. One that opts in, with `NitroApp.register(App, props, { splashScreen:
// { preventAutoHide: true } })`, keeps it until `update` returns
// `Hide.make(...)`, or until the safety timeout.
import { Command } from "@effect/ui"
import { SplashScreen as NativeSplashScreen } from "app-splashscreen"
import { Duration, Effect, Layer, Schema } from "effect"
import type { Window } from "nitro-ui-renderer"

/** The runner's `splashScreen` option. */
export interface Options {
  /** Keep the splash up after the first render, until `Hide` or the timeout. */
  readonly preventAutoHide: boolean
  /**
   * Hides the splash anyway after this long, so a forgotten `Hide` can't
   * leave the app stuck behind it. Defaults to `defaultTimeout`.
   */
  readonly timeout?: Duration.Input | undefined
}

/** How long a held splash stays up when nothing hides it. */
export const defaultTimeout: Duration.Input = "10 seconds"
/** How long a fade lasts when `Hide` doesn't say, as Expo's default. */
export const defaultFadeDuration = 400

/** What happened to the splash on this launch. */
export const LaunchOutcome = Schema.Literals([
  /** The app didn't opt in: the splash went at first render. */
  "notHeld",
  /** Held, and not hidden yet. */
  "holding",
  /** Held, then hidden by the `Hide` Command. */
  "hiddenByCommand",
  /** Held, then hidden by the safety timeout. */
  "hiddenByTimeout",
  /** The app opted in, but the splash couldn't be held (iOS: no launch storyboard). */
  "failedToHold"
])
export type LaunchOutcome = typeof LaunchOutcome.Type

/** This launch's splash screen, as `GetLaunch` reads it. */
export const LaunchReport = Schema.Struct({
  outcome: LaunchOutcome,
  /** How long the splash was held, in milliseconds, once it was hidden. */
  heldMs: Schema.NullOr(Schema.Number),
  /** The safety timeout in milliseconds, when the splash was held. */
  timeoutMs: Schema.NullOr(Schema.Number),
  /** Whether the hide faded. */
  faded: Schema.Boolean,
  /** Why it couldn't be held, for `failedToHold`. */
  reason: Schema.NullOr(Schema.String)
})
export type LaunchReport = typeof LaunchReport.Type

/** What a `Hide` did. */
export const HideResult = Schema.Struct({
  /** False when no splash was held: never held, or already hidden. */
  hidden: Schema.Boolean,
  /** Whether it fades out. False without `fade`, and on Android before 12. */
  faded: Schema.Boolean
})
export type HideResult = typeof HideResult.Type

/** The splash couldn't be hidden as asked: a fade duration that isn't 0 or more milliseconds. */
export class SplashScreenFailed extends Schema.TaggedError<SplashScreenFailed>()("SplashScreenFailed", {
  reason: Schema.String
}) {}

let native: NativeSplashScreen | undefined
const getNative = () => (native ??= new NativeSplashScreen())

// One app window per process on both platforms, so one launch's state.
// A JS reload starts a fresh copy of this module.
let held: { readonly window: Window; readonly start: number; readonly timer: number } | undefined
let report: LaunchReport = { outcome: "notHeld", heldMs: null, timeoutMs: null, faded: false, reason: null }

/**
 * Holds `window`'s splash when `options` opt in. NitroApp calls it while it
 * creates the window, before the first render, which is the only time it
 * works: iOS overlays the storyboard before the window shows, and Android
 * keeps the system splash only until its first draw.
 */
export const holdAtLaunch = (window: Window, options: Options | undefined): void => {
  if (options?.preventAutoHide !== true) return
  const timeoutMs = Duration.toMillis(options.timeout ?? defaultTimeout)
  try {
    window.showSplashScreen(getNative().launchStoryboardName)
  } catch (error) {
    report = { ...report, outcome: "failedToHold", reason: nativeReason(error) }
    return
  }
  const timer = setTimeout(() => release(false, "hiddenByTimeout"), timeoutMs)
  held = { window, start: performance.now(), timer }
  report = { ...report, outcome: "holding", timeoutMs }
}

// Hides the held splash, fading over `fadeMs` when given. False when none is held.
const release = (fadeMs: number | false, outcome: "hiddenByCommand" | "hiddenByTimeout"): HideResult => {
  const current = held
  if (current === undefined) return { hidden: false, faded: false }
  held = undefined
  clearTimeout(current.timer)
  // The fade's cover has to be in place before the splash comes off. A fade
  // that can't start mustn't keep the splash up.
  let faded = false
  try {
    faded = fadeMs !== false && getNative().prepareFade(fadeMs)
  } catch {
    // Hidden without the fade; `faded: false` says so.
  }
  current.window.hideSplashScreen()
  report = { ...report, outcome, heldMs: Math.round(performance.now() - current.start), faded }
  return { hidden: true, faded }
}

/**
 * Hides the held splash, fading it out over `duration` milliseconds when
 * `fade` is set. Hiding when nothing is held succeeds with `hidden: false`,
 * as Expo's `hideAsync` does.
 */
export const hide = (
  options: { readonly fade?: boolean | undefined; readonly duration?: number | undefined } = {}
): Effect.Effect<HideResult, SplashScreenFailed> =>
  Effect.suspend(() => {
    const duration = options.duration ?? defaultFadeDuration
    if (!Number.isFinite(duration) || duration < 0) {
      return Effect.fail(new SplashScreenFailed({ reason: `The fade duration must be 0 or more milliseconds, not ${duration}.` }))
    }
    return Effect.try({
      try: () => release(options.fade === true ? duration : false, "hiddenByCommand"),
      catch: (error) => new SplashScreenFailed({ reason: nativeReason(error) })
    })
  })

/** What happened to the splash on this launch. */
export const launchReport: Effect.Effect<LaunchReport> = Effect.sync(() => report)

/**
 * Hides the held splash, with an optional fade. Return it from `update` once
 * the Model says the first screen is ready:
 *
 * ```ts
 * SucceededLoad: ($, { items }) =>
 *   $.evolve({ items }).run(SplashScreen.Hide.make({ fade: true }).pipe(Command.match({ ... })))
 * ```
 */
export class Hide extends Command.Service<Hide>()("effect-ui-nitro/SplashScreen/Hide", {
  args: {
    /** Fade out instead of going at once. */
    fade: Schema.optional(Schema.Boolean),
    /** The fade's length in milliseconds. Defaults to `defaultFadeDuration`. */
    duration: Schema.optional(Schema.Number)
  },
  success: HideResult,
  error: SplashScreenFailed
}) {
  static readonly layer = this.toLayer((options) => hide(options))
}

/** Reads what happened to the splash on this launch. */
export class GetLaunch extends Command.Service<GetLaunch>()("effect-ui-nitro/SplashScreen/GetLaunch", {
  success: LaunchReport
}) {
  static readonly layer = this.toLayer(() => launchReport)
}

/** Every splash screen Command. */
export type Services = Hide | GetLaunch

/** The live splash screen Commands. */
export const layer = Layer.mergeAll(Hide.layer, GetLaunch.layer)

/**
 * The native error's own message, without Nitro's method prefix on iOS or
 * the exception class on Android.
 */
const nativeReason = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  return message.split("\n")[0]!
    .replace(/^\w+\.\w+\(\.\.\.\):\s*/, "")
    .replace(/^[\w.$]+(Exception|Error):\s*/, "")
}
