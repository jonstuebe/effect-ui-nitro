import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/SMS'

/** A file to attach, as Expo's `SMSAttachment`. */
export interface SMSAttachment {
  /** A `file://` URI. */
  uri: string
  /** Its MIME type (`image/png`). Defaults to the one its extension implies. */
  mimeType?: string
  /** The name the recipient sees. Defaults to the file's own name. */
  filename?: string
}

/**
 * How the composer closed, as Expo's `SMSResponse`. iOS reports `sent` or
 * `cancelled`; Android's messaging app doesn't report anything, so it's
 * always `unknown` there.
 */
export type SMSResult = 'sent' | 'cancelled' | 'unknown'

/**
 * Why the composer didn't open or the message didn't go:
 * - `unavailable`: the device can't send texts (the iOS simulator, a tablet
 *   without Messages, no messaging app on Android), or can't attach files.
 * - `badAttachment`: an attachment isn't a readable `file://` URI.
 * - `alreadyComposing`: a composer is already open.
 * - `failed`: anything else, such as iOS failing to send, or no screen to
 *   show the composer over.
 */
export type SMSError = 'unavailable' | 'badAttachment' | 'alreadyComposing' | 'failed'

/** How `sendSMS` ended. `error` and `message` are set when it failed. */
export interface SMSResponse {
  /**
   * Expo's `result`. Not named `result`: Swift's generated C++ for a struct
   * with that field shadows its own `result` parameter and doesn't compile.
   */
  outcome?: SMSResult
  error?: SMSError
  /** What went wrong, for a person to read. */
  message?: string
  /** The attachment's URI, with `badAttachment`. */
  uri?: string
}

/**
 * The system SMS composer: `MFMessageComposeViewController` on iOS, the
 * default messaging app through an `smsto:` or `ACTION_SEND` intent on
 * Android. nitro-ui 0.3.0 has no SMS API.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridSMS' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridSMS' } })
export declare class SMS extends HybridObject {
  public constructor()
  /** Whether the device can send texts. Always false on the iOS simulator. */
  isAvailable(): boolean
  /**
   * Opens the composer with `addresses` and `message` filled in, over the
   * frontmost screen, and resolves once it closes. Failures resolve with
   * `error` rather than rejecting, so each has its own kind.
   */
  sendSMS(addresses: string[], message: string, attachments: SMSAttachment[]): Promise<SMSResponse>
}
