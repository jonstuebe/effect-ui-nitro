import { Android, iOS, type HybridObject } from 'nitro-core'
import type { ClipboardChange } from './types/ClipboardChange'
import type { ClipboardImage } from './types/ClipboardImage'
import type { ListenerSubscription } from './types/ListenerSubscription'

export * from '#nitro/Clipboard'

/**
 * The system clipboard: `UIPasteboard.general` on iOS, `ClipboardManager` on
 * Android. nitro-ui 0.3.0 has no clipboard API. Modelled on `expo-clipboard`.
 *
 * The `has*` methods read only the clipboard's type information, so they
 * don't show iOS's "pasted from" banner or Android 12's paste toast. The
 * `get*` methods read the content and do.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridClipboard' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridClipboard' } })
export declare class Clipboard extends HybridObject {
  public constructor()

  /** The clipboard's plain text, or an empty string when it holds none. */
  getString(): Promise<string>
  /** Replaces the clipboard's content with plain text. */
  setString(text: string): Promise<void>
  /** Whether the clipboard holds text, without reading it. */
  hasString(): Promise<boolean>

  /** The clipboard's http(s) URL, or `undefined` when it holds none. */
  getUrl(): Promise<string | undefined>
  /** Replaces the clipboard's content with a URL. Rejects one that doesn't parse. */
  setUrl(url: string): Promise<void>
  /** Whether the clipboard holds a URL, without reading it. */
  hasUrl(): Promise<boolean>

  /** The clipboard's image as PNG, or `undefined` when it holds none. */
  getImage(): Promise<ClipboardImage | undefined>
  /** Whether the clipboard holds an image, without reading it. */
  hasImage(): Promise<boolean>

  /**
   * Calls `listener` whenever the clipboard's content changes, with the
   * kinds of content it now holds. iOS reports changes from other apps when
   * this app returns to the foreground; Android 10 and later only while this
   * app has focus.
   */
  addChangeListener(listener: (change: ClipboardChange) => void): ListenerSubscription
}
