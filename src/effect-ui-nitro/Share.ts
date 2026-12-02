// The system share sheet as an Effect UI Command. nitro-ui 0.3.0 has no
// share API, so the native side is the app-local module in Modules/ShareSheet.
//
// It's a `Command.Service`: components issue `Share.make(...)` and map the
// result with `Command.match`, the app provides `Share.layer` (NitroApp does),
// and a story or test can swap in a fake with `Share.toLayer(...)`.
import { Command } from "@effect/ui"
import { ShareSheet } from "app-sharesheet"
import { Effect, Schema } from "effect"

/** How the share sheet closed. */
export const ShareResult = Schema.Struct({
  /**
   * True when the person picked a share target. On iOS, it's also false
   * when they cancelled inside it (closed the Mail composer without
   * sending). Android only reports which app they picked.
   */
  completed: Schema.Boolean,
  /**
   * The target they picked: a `UIActivity.ActivityType` raw value on iOS, the
   * target app's package name on Android.
   */
  target: Schema.optional(Schema.String)
})
export type ShareResult = typeof ShareResult.Type

/** The share sheet couldn't open: nothing to share, no screen, or one already open. */
export class ShareFailed extends Schema.TaggedError<ShareFailed>()("ShareFailed", {
  reason: Schema.String
}) {}

let native: ShareSheet | undefined
const getNative = () => (native ??= new ShareSheet())

/**
 * Opens the share sheet over the frontmost screen, and succeeds once it
 * closes. Give at least one of `text` and `url`. `subject` is a subject line
 * for apps that use one, and the chooser's title on Android.
 */
export class Share extends Command.Service<Share>()("effect-ui-nitro/Share", {
  args: {
    text: Schema.optional(Schema.String),
    url: Schema.optional(Schema.String),
    subject: Schema.optional(Schema.String)
  },
  success: ShareResult,
  // One sheet opens at a time. A second share while one is open fails with
  // ShareFailed; check `h.isRunning(Share)` to avoid issuing it.
  error: ShareFailed
}) {
  static readonly layer = this.toLayer(({ text, url, subject }) =>
    !text && !url
      ? Effect.fail(new ShareFailed({ reason: "Give the share sheet some text or a URL to share." }))
      : Effect.tryPromise({
        try: () => getNative().share({ text, url, subject }),
        catch: (error) => new ShareFailed({ reason: nativeReason(error) })
      }).pipe(Effect.map(({ completed, target }) => ({ completed, target })))
  )
}

/**
 * The native error's own message. Nitro prefixes it with the method
 * (`ShareSheet.share(...): `) on iOS, and on Android it's the exception's
 * whole description, its class name and stack trace included.
 */
const nativeReason = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  const firstLine = message.split("\n")[0]!
  return firstLine
    .replace(/^ShareSheet\.share\(\.\.\.\):\s*/, "")
    .replace(/^[\w.$]+(Exception|Error):\s*/, "")
}
