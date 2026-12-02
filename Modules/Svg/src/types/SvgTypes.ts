/**
 * How the drawing fills the view, as Expo's `contentFit`:
 * - `contain`: the whole drawing, keeping its aspect ratio, centred.
 * - `cover`: fills the view keeping its aspect ratio, cropping the edges.
 * - `fill`: fills the view, stretching the drawing.
 */
export type SvgContentFit = 'contain' | 'cover' | 'fill'

/**
 * Why a source didn't draw:
 * - `invalidSvg`: the markup isn't SVG the renderer can parse.
 * - `loadFailed`: the URI couldn't be read: no network, an HTTP error
 *   (with `status`), a missing file or an unsupported scheme.
 */
export type SvgErrorKind = 'invalidSvg' | 'loadFailed'

export interface SvgError {
  kind: SvgErrorKind
  message: string
  /** The HTTP status when the server answered with an error. */
  status?: number
}

/** The drawing's own size, from its `width`/`height` or else its `viewBox`. */
export interface SvgSize {
  width: number
  height: number
}
