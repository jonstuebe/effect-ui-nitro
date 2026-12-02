// The SMS composer, after expo-sms: MFMessageComposeViewController on iOS,
// the default messaging app on Android. nitro-ui 0.3.0 has none, so the
// native side is the app-local module in Modules/SMS.
//
// Components issue `SendSMS` and `IsSMSAvailable` and map their results with
// `Command.match`; NitroApp provides `layer`. Other Effects can use `sendSMS`
// and `isAvailable` directly.
import { Command } from "@effect/ui"
import { SMS as NativeSMS, type SMSResponse as NativeResponse } from "app-sms"
import { Effect, Layer, Schema } from "effect"

/** A file to attach, as Expo's `SMSAttachment`. */
export const SMSAttachment = Schema.Struct({
  /** A `file://` URI. */
  uri: Schema.String,
  /** Its MIME type (`image/png`). Defaults to the one its extension implies. */
  mimeType: Schema.optional(Schema.String),
  /** The name the recipient sees. Defaults to the file's own name. */
  filename: Schema.optional(Schema.String)
})
export type SMSAttachment = typeof SMSAttachment.Type

/**
 * How the composer closed. iOS reports `sent` or `cancelled`; Android's
 * messaging app doesn't say, so it's always `unknown` there.
 */
export const SMSResult = Schema.Literals(["sent", "cancelled", "unknown"])
export type SMSResult = typeof SMSResult.Type

export const SMSResponse = Schema.Struct({ result: SMSResult })
export type SMSResponse = typeof SMSResponse.Type

// Errors

/**
 * The device can't send texts, or can't attach files. Always so on the iOS
 * simulator, which has no Messages app.
 */
export class SMSUnavailable extends Schema.TaggedError<SMSUnavailable>()("SMSUnavailable", {
  reason: Schema.String
}) {}
/** An attachment isn't a readable `file://` URI, or Messages won't take it. */
export class SMSBadAttachment extends Schema.TaggedError<SMSBadAttachment>()("SMSBadAttachment", {
  uri: Schema.String,
  reason: Schema.String
}) {}
/** A composer is already open. */
export class SMSAlreadyComposing extends Schema.TaggedError<SMSAlreadyComposing>()("SMSAlreadyComposing", {}) {}
/** Anything else: iOS failed to send, or there was no screen to show the composer over. */
export class SMSFailed extends Schema.TaggedError<SMSFailed>()("SMSFailed", {
  reason: Schema.String
}) {}

export const SMSError = Schema.Union([SMSUnavailable, SMSBadAttachment, SMSAlreadyComposing, SMSFailed])
export type SMSError = typeof SMSError.Type

const fromNative = ({ outcome, error, message, uri }: NativeResponse): Effect.Effect<SMSResponse, SMSError> => {
  const reason = message ?? "Couldn't send the message."
  switch (error) {
    case undefined:
      return Effect.succeed({ result: outcome ?? "unknown" })
    case "unavailable":
      return Effect.fail(new SMSUnavailable({ reason }))
    case "badAttachment":
      return Effect.fail(new SMSBadAttachment({ uri: uri ?? "", reason }))
    case "alreadyComposing":
      return Effect.fail(new SMSAlreadyComposing())
    case "failed":
      return Effect.fail(new SMSFailed({ reason }))
  }
}

/**
 * Nitro prefixes the native message with the method on iOS, and on Android
 * it's the exception's whole description, class name and stack trace included.
 */
const nativeReason = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).split("\n")[0]!
    .replace(/^SMS\.\w+\(\.\.\.\):\s*/, "")
    .replace(/^[\w.$]+(Exception|Error):\s*/, "")

// Native

let native: NativeSMS | undefined
const getNative = () => (native ??= new NativeSMS())

// Effects

/** Whether the device can send texts. Always false on the iOS simulator. */
export const isAvailable: Effect.Effect<boolean> = Effect.sync(() => getNative().isAvailable())

/**
 * Opens the composer with the recipients and message filled in, and
 * succeeds once it closes. One composer opens at a time; a second fails
 * with `SMSAlreadyComposing`.
 */
export const sendSMS = (
  addresses: string | ReadonlyArray<string>,
  message: string,
  options?: { readonly attachments?: ReadonlyArray<SMSAttachment> | undefined }
): Effect.Effect<SMSResponse, SMSError> =>
  Effect.tryPromise({
    try: () =>
      getNative().sendSMS(
        typeof addresses === "string" ? [addresses] : [...addresses],
        message,
        (options?.attachments ?? []).map(({ uri, mimeType, filename }) => ({ uri, mimeType, filename }))
      ),
    catch: (error) => new SMSFailed({ reason: nativeReason(error) })
  }).pipe(Effect.flatMap(fromNative))

// Commands

/** Whether the device can send texts. */
export class IsSMSAvailable extends Command.Service<IsSMSAvailable>()("effect-ui-nitro/SMS/IsSMSAvailable", {
  success: Schema.Boolean
}) {
  static readonly layer = this.toLayer(() => isAvailable)
}

/**
 * Opens the composer over the frontmost screen, and succeeds once it
 * closes. One composer opens at a time: a second fails with
 * `SMSAlreadyComposing`, so check `h.isRunning(SendSMS)` before issuing it.
 */
export class SendSMS extends Command.Service<SendSMS>()("effect-ui-nitro/SMS/SendSMS", {
  args: {
    addresses: Schema.Array(Schema.String),
    message: Schema.String,
    attachments: Schema.optional(Schema.Array(SMSAttachment))
  },
  success: SMSResponse,
  error: SMSError
}) {
  static readonly layer = this.toLayer(({ addresses, message, attachments }) =>
    sendSMS(addresses, message, { attachments })
  )
}

/** Every SMS Command, which NitroApp provides. */
export type Services = IsSMSAvailable | SendSMS

export const layer = Layer.mergeAll(IsSMSAvailable.layer, SendSMS.layer)
