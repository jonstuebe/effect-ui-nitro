// Haptic feedback as Effect UI Commands. nitro-ui 0.3.0 has no haptics API,
// so the native side is the app-local module in Modules/Haptics, modelled on
// expo-haptics.
//
// Each kind of feedback is a `Command.Service` that can't fail: components
// issue `Haptics.Impact.make({ style: "light" })`, usually piped through
// `Command.asNoop`, the app provides `Haptics.layer` (NitroApp does), and a
// story or test can swap one in with `toLayer(...)`. The same feedback is
// plain Effects too (`impact`, `notification`, `selection`), for use inside
// other Effects.
import { Command } from "@effect/ui"
import { Haptics as NativeHaptics } from "app-haptics"
import { Effect, Layer, Schema } from "effect"

/** The mass of the objects in the collision an impact simulates. */
export const ImpactFeedbackStyle = Schema.Literals(["light", "medium", "heavy", "soft", "rigid"])
export type ImpactFeedbackStyle = typeof ImpactFeedbackStyle.Type

/** The outcome a notification reports. */
export const NotificationFeedbackType = Schema.Literals(["success", "warning", "error"])
export type NotificationFeedbackType = typeof NotificationFeedbackType.Type

let native: NativeHaptics | undefined
const getNative = () => (native ??= new NativeHaptics())

// Haptics are a nicety: a native error is logged, never a failure that
// would stop the component that asked for a tap.
const send = (kind: string, run: (haptics: NativeHaptics) => void): Effect.Effect<void> =>
  Effect.try(() => run(getNative())).pipe(
    Effect.catch((error) => Effect.logWarning(`Haptics: couldn't send ${kind}`, error))
  )

/** A collision between UI elements, of the given mass. */
export const impact = (style: ImpactFeedbackStyle = "medium") => send(`impact ${style}`, (h) => h.impact(style))
/** A task finished with the given outcome. */
export const notification = (type: NotificationFeedbackType = "success") =>
  send(`notification ${type}`, (h) => h.notification(type))
/** The selection changed, as when a picker moves to the next value. */
export const selection = send("selection", (h) => h.selection())

/** Sends an impact: `medium` unless `style` says otherwise. */
export class Impact extends Command.Service<Impact>()("effect-ui-nitro/Haptics/Impact", {
  args: { style: Schema.optional(ImpactFeedbackStyle) },
  success: Schema.Void
}) {
  static readonly layer = this.toLayer(({ style }) => impact(style))
}

/** Sends a notification: `success` unless `type` says otherwise. */
export class Notification extends Command.Service<Notification>()("effect-ui-nitro/Haptics/Notification", {
  args: { type: Schema.optional(NotificationFeedbackType) },
  success: Schema.Void
}) {
  static readonly layer = this.toLayer(({ type }) => notification(type))
}

/** Sends a selection tick. */
export class Selection extends Command.Service<Selection>()("effect-ui-nitro/Haptics/Selection", {
  success: Schema.Void
}) {
  static readonly layer = this.toLayer(() => selection)
}

/** Every haptics Command. */
export type Services = Impact | Notification | Selection

/** The live haptics Commands, on the native module. */
export const layer = Layer.mergeAll(Impact.layer, Notification.layer, Selection.layer)
