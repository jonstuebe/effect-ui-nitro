/**
 * An image read from the clipboard by {@linkcode Clipboard.getImage}.
 */
export interface ClipboardImage {
  /** The image as a PNG `data:` URI, ready for an `Image` source. */
  data: string
  /** Width: in points on iOS, in pixels on Android. */
  width: number
  /** Height: in points on iOS, in pixels on Android. */
  height: number
}
