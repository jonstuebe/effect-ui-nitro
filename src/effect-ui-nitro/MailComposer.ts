// The system mail composer, after expo-mail-composer: MFMailComposeViewController
// on iOS (a `mailto:` URL without a Mail account), a mail app on Android.
// nitro-ui 0.3.0 has none, so the native side is the app-local module in
// Modules/MailComposer.
//
// Components issue `ComposeMail` and map its result with `Command.match`;
// NitroApp provides `layer`. Other Effects can use `compose` and
// `isAvailable` directly.
import { Command } from "@effect/ui"
import { MailComposer as NativeMailComposer } from "app-mailcomposer"
import { Effect, Layer, Schema } from "effect"

// Shapes

const optionsFields = {
  recipients: Schema.optional(Schema.Array(Schema.String)),
  ccRecipients: Schema.optional(Schema.Array(Schema.String)),
  bccRecipients: Schema.optional(Schema.Array(Schema.String)),
  subject: Schema.optional(Schema.String),
  body: Schema.optional(Schema.String),
  /** `body` is HTML. Android mail apps get it as styled text; the iOS `mailto:` fallback as plain text. */
  isHtml: Schema.optional(Schema.Boolean),
  /** `file://` URIs, inside `FileSystem.Paths.document` or `.cache`. */
  attachments: Schema.optional(Schema.Array(Schema.String))
}
/** The mail to fill in. The person can edit every field before sending. */
export const MailOptions = Schema.Struct(optionsFields)
export type MailOptions = typeof MailOptions.Type

/**
 * How the composer closed. Only iOS's in-app composer tells `sent`, `saved`
 * (as a draft) and `cancelled` apart. The iOS `mailto:` fallback and every
 * Android mail app are `undetermined`: the app can't see what happened.
 */
export const MailStatus = Schema.Literals(["sent", "saved", "cancelled", "undetermined"])
export type MailStatus = typeof MailStatus.Type

export const MailResult = Schema.Struct({ status: MailStatus })
export type MailResult = typeof MailResult.Type

// Errors

/**
 * Nothing can send mail: no Mail account and no app for `mailto:` links on
 * iOS (attachments need the account), no mail app on Android.
 */
export class MailUnavailable extends Schema.TaggedError<MailUnavailable>()("MailUnavailable", {
  message: Schema.String
}) {}

/** An attachment isn't a `file://` URI, isn't there, can't be read, or (Android) is outside the app's directories. */
export class InvalidAttachment extends Schema.TaggedError<InvalidAttachment>()("InvalidAttachment", {
  message: Schema.String
}) {}

/** A composer is already open. Check `h.isRunning(ComposeMail)` to avoid this. */
export class AlreadyComposing extends Schema.TaggedError<AlreadyComposing>()("AlreadyComposing", {
  message: Schema.String
}) {}

/** Anything else: no screen to present on, or iOS Mail failed to queue the message. */
export class MailFailed extends Schema.TaggedError<MailFailed>()("MailFailed", {
  message: Schema.String
}) {}

export const MailComposerError = Schema.Union([MailUnavailable, InvalidAttachment, AlreadyComposing, MailFailed])
export type MailComposerError = typeof MailComposerError.Type

// Native

let native: NativeMailComposer | undefined
const getNative = () => (native ??= new NativeMailComposer())

const codes = {
  NotAvailable: MailUnavailable,
  BadAttachment: InvalidAttachment,
  AlreadyComposing,
  Failed: MailFailed
} as const

/**
 * The native module starts each rejection with `[Code]`. Nitro puts the
 * method in front of it on iOS, and the exception's class name and stack
 * trace around it on Android, so look for it in the first line.
 */
const fromNative = (error: unknown): MailComposerError => {
  const firstLine = (error instanceof Error ? error.message : String(error)).split("\n")[0]!
  const match = /\[(NotAvailable|BadAttachment|AlreadyComposing|Failed)\]\s*(.*)$/.exec(firstLine)
  return match
    ? new codes[match[1] as keyof typeof codes]({ message: match[2]! })
    : new MailFailed({ message: firstLine })
}

// Effects

/**
 * Whether mail can be composed in the app: iOS has a Mail account set up
 * (never on the simulator, where `compose` falls back to `mailto:`), or an
 * Android app handles `mailto:`.
 */
export const isAvailable: Effect.Effect<boolean> = Effect.sync(() => getNative().isAvailable())

/** Opens the composer filled in with `options`, and succeeds once it closes. */
export const compose = (options: MailOptions = {}): Effect.Effect<MailResult, MailComposerError> =>
  Effect.tryPromise({
    try: () =>
      getNative().compose({
        ...options,
        recipients: options.recipients && [...options.recipients],
        ccRecipients: options.ccRecipients && [...options.ccRecipients],
        bccRecipients: options.bccRecipients && [...options.bccRecipients],
        attachments: options.attachments && [...options.attachments]
      }),
    catch: fromNative
  }).pipe(Effect.map(({ status }) => ({ status })))

// Commands

/** `isAvailable` as a Command. */
export class IsMailAvailable extends Command.Service<IsMailAvailable>()("effect-ui-nitro/MailComposer/IsMailAvailable", {
  success: Schema.Boolean
}) {
  static readonly layer = this.toLayer(() => isAvailable)
}

/**
 * `compose` as a Command. One composer opens at a time: a second fails with
 * `AlreadyComposing`, so check `h.isRunning(ComposeMail)` before issuing it.
 */
export class ComposeMail extends Command.Service<ComposeMail>()("effect-ui-nitro/MailComposer/ComposeMail", {
  args: optionsFields,
  success: MailResult,
  error: MailComposerError
}) {
  static readonly layer = this.toLayer((options) => compose(options))
}

/** Every mail Command, which NitroApp provides. */
export type Services = IsMailAvailable | ComposeMail

export const layer = Layer.mergeAll(IsMailAvailable.layer, ComposeMail.layer)
