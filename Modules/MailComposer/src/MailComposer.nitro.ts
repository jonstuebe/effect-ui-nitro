import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/MailComposer'

/** The mail to fill in. Every field is optional; the person can edit them all before sending. */
export interface MailOptions {
  recipients?: string[]
  ccRecipients?: string[]
  bccRecipients?: string[]
  subject?: string
  body?: string
  /** `body` is HTML. Android mail apps get it as styled text, which most render. */
  isHtml?: boolean
  /** `file://` URIs of files to attach, inside the app's document or cache directory. */
  attachments?: string[]
}

/**
 * How the composer closed. Only iOS's in-app composer can tell `sent`,
 * `saved` and `cancelled` apart; the iOS `mailto:` fallback and every
 * Android mail app report `undetermined`.
 */
export type MailStatus = 'sent' | 'saved' | 'cancelled' | 'undetermined'

export interface MailResult {
  status: MailStatus
}

/**
 * The system mail composer: `MFMailComposeViewController` on iOS, falling
 * back to a `mailto:` URL when no Mail account is set up; a mail app opened
 * with `ACTION_SENDTO` or `ACTION_SEND` on Android. nitro-ui 0.3.0 has none.
 *
 * Rejections start with a code the TypeScript side maps to a typed error:
 * `[NotAvailable]`, `[BadAttachment]`, `[AlreadyComposing]` or `[Failed]`.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridMailComposer' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridMailComposer' } })
export declare class MailComposer extends HybridObject {
  public constructor()
  /**
   * Whether mail can be composed in the app: iOS has a Mail account set up
   * (never on the simulator), or Android has an app that handles `mailto:`.
   */
  isAvailable(): boolean
  /** Opens the composer filled in with `options`, and resolves once it closes. */
  compose(options: MailOptions): Promise<MailResult>
}
