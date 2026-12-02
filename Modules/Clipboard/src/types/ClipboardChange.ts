import type { ClipboardContentType } from './ClipboardContentType'

/**
 * Sent to a {@linkcode Clipboard.addChangeListener} listener when the
 * clipboard's content changes.
 */
export interface ClipboardChange {
  /** The kinds of content the clipboard now holds. Empty when it was cleared. */
  contentTypes: ClipboardContentType[]
}
