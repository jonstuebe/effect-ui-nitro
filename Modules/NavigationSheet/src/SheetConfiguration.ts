import type { SheetDetent } from './SheetDetent'

/** The sheet options nitro-ui-navigation's screen doesn't have. */
export interface SheetConfiguration {
  /** Heights the sheet rests at, lowest first. Android allows at most 3. */
  detents: SheetDetent[]
  /** Moves the sheet to this detent, animated, when it rests elsewhere. */
  selectedDetentIndex?: number
  /** Detents up to this index leave the screen behind undimmed and usable; -1 for none. */
  largestUndimmedDetentIndex: number
  /** Whether scrolling content at its edge moves the sheet to another detent. */
  expandsWhenScrolledToEdge: boolean
  /** iOS only: whether the sheet stays attached to the bottom edge in compact height. */
  edgeAttachedInCompactHeight: boolean
  /** Whether a swipe down, a tap outside or Back closes the sheet. */
  dismissible: boolean
}
