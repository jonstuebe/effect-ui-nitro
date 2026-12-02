// The software keyboard as Effect UI Subscriptions and Commands: a port of
// nitro-ui's `useKeyboardInset` and its `Keyboard.dismiss`.
import { Command, Component, Subscription } from "@effect/ui"
import { Context, Effect, Queue, Stream } from "effect"
import { Keyboard } from "nitro-ui-renderer"

/**
 * Where the keyboard inset comes from: the root `ViewController`'s
 * `keyboardInset` and its listener. `NitroApp.register` provides it. The
 * default reports 0 and never changes, as when no keyboard exists.
 */
export interface KeyboardInsets {
  readonly current: () => number
  readonly listen: (listener: (inset: number) => void) => () => void
}

export const KeyboardInsets = Context.Reference<KeyboardInsets>("effect-ui-nitro/Keyboard/KeyboardInsets", {
  defaultValue: () => ({ current: () => 0, listen: () => () => {} })
})

/**
 * A Subscription that sends the bottom inset the docked keyboard covers above
 * the safe area, in points: the current inset when it starts, then each
 * change while the keyboard moves. Pad a view's bottom by it to keep the view
 * above the keyboard.
 */
export const onKeyboardInset = <Msg>(
  toMessage: (inset: number) => Msg
): Subscription.Subscription<Msg> =>
  Subscription.make(
    "effect-ui-nitro/keyboardInset",
    Stream.unwrap(Effect.map(Effect.service(KeyboardInsets), (source) =>
      Stream.callback<number>((queue) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            Queue.offerUnsafe(queue, source.current())
            return source.listen((inset) => Queue.offerUnsafe(queue, inset))
          }),
          (stop) => Effect.sync(stop)
        ), { bufferSize: 1, strategy: "sliding" }).pipe(
          Stream.changes,
          Stream.map(toMessage)
        ))
    )
  )

/** Hides the software keyboard and ends editing, once the keyboard has gone. */
export const DismissKeyboard = Command.make(
  "DismissKeyboard",
  {},
  () => Effect.promise(() => Keyboard.dismiss()).pipe(Effect.ignore, Effect.as(Component.noop))
)
