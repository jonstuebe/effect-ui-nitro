/**
 * How a detent's `value` is measured: a fraction of the tallest a sheet can
 * be, a fixed height in points, or the screen content's height in points
 * (the platform adds its own grabber, header and bottom inset).
 */
export type SheetDetentKind = 'fraction' | 'height' | 'content'

/** One height a sheet can rest at. */
export interface SheetDetent {
  kind: SheetDetentKind
  value: number
}
