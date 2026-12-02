import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/ShareSheet'

/** What to share. Give at least one of `text` and `url`. */
export interface ShareContent {
  /** Plain text: a message, or a URL written as text. */
  text?: string
  /** A link. Apps that understand links (Messages, Mail, Notes) show a preview. */
  url?: string
  /** A subject line, for apps that use one (Mail). Android shows it as the chooser's title. */
  subject?: string
}

/** How the share sheet closed. */
export interface ShareResult {
  /**
   * True when the person picked a share target. On iOS, it's also false
   * when they cancelled inside it (closed the Mail composer without
   * sending). Android only reports which app they picked, not whether
   * they then sent anything.
   */
  completed: boolean
  /**
   * The target they picked: a `UIActivity.ActivityType` raw value on iOS
   * (`com.apple.UIKit.activity.Mail`), the target app's package name on
   * Android (`com.google.android.gm`).
   */
  target?: string
}

/**
 * The system share sheet: `UIActivityViewController` on iOS, the
 * `ACTION_SEND` chooser on Android. nitro-ui 0.3.0 has no share API.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridShareSheet' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridShareSheet' } })
export declare class ShareSheet extends HybridObject {
  public constructor()
  /**
   * Opens the share sheet over the frontmost screen and resolves once it
   * closes. Rejects when there's nothing to share, when no screen is
   * showing, or when another share sheet is already open.
   */
  share(content: ShareContent): Promise<ShareResult>
}
