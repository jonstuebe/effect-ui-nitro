import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'
import type { SvgContentFit, SvgError, SvgSize } from './types/SvgTypes'

export * from '#nitro/SvgView'

/**
 * Draws an SVG document as vectors, redrawn at the view's size and the
 * screen's scale: SwiftDraw on iOS, AndroidSVG on Android. nitro-ui 0.3.0
 * has no SVG. Modelled on react-native-svg's `SvgXml`/`SvgUri` and
 * expo-image's `contentFit` and `tintColor`.
 *
 * Give it a size through layout; it has no intrinsic size.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridSvgView' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridSvgView' } })
export declare class SvgView extends View {
  public constructor()
  /** SVG markup to draw. Wins over `uri`. */
  xml: string | undefined
  /** An `https://` or `file://` URI of an SVG document, read off the main thread. */
  uri: string | undefined
  /**
   * A `0xRRGGBBAA` colour that replaces every non-transparent pixel, keeping
   * its alpha, for single-colour icons. `undefined` draws the SVG's own colours.
   */
  tintColor: number | undefined
  contentFit: SvgContentFit
  /** The source parsed and will draw. */
  onLoad: ((size: SvgSize) => void) | undefined
  /** The source didn't parse or couldn't be read. The view draws nothing until the source changes. */
  onError: ((error: SvgError) => void) | undefined
}
