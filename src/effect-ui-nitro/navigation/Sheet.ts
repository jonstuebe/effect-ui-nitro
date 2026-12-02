// The sheet options nitro-ui-navigation 0.3.0's screen doesn't have, for
// StackHost. nitro-ui-navigation presents a modal screen as a sheet with
// fraction detents, a grabber and corners; the app-local `NavigationSheet`
// module follows that sheet and sets the rest: fixed-height and
// fit-to-contents detents, the selected detent, dimming, scrolling at the
// edge, and dismissal, and reports drags and blocked dismissals.
import { NavigationSheet, type SheetConfiguration, type SheetDetent as NativeDetent } from "app-navigationsheet"
import type { ViewController } from "nitro-ui-renderer/hybrids"
import type { NitroNode } from "../NitroHost"
import type { ScreenOptions, SheetDetent } from "./StackElements"

/** The options and events that need the module. */
export const usesModule = (options: ScreenOptions, node: NitroNode): boolean => {
  const handlers = node.events?.handlers
  return (
    options.presentation === "modal" &&
    (options.sheetAllowedDetents === "fitToContents" ||
      options.sheetAllowedDetents?.some((detent) => typeof detent !== "number") === true ||
      options.sheetSelectedDetentIndex !== undefined ||
      options.sheetLargestUndimmedDetentIndex !== undefined ||
      options.sheetExpandsWhenScrolledToEdge !== undefined ||
      options.sheetEdgeAttachedInCompactHeight !== undefined ||
      options.sheetDismissible !== undefined ||
      handlers?.sheetDetentChange !== undefined ||
      handlers?.sheetDismissAttempt !== undefined)
  )
}

/**
 * The detents nitro-ui-navigation gets: the fractions when they're all
 * fractions, else as many evenly spaced stand-ins, so it opens the sheet at
 * the right index until the module sets the real heights.
 */
export const libraryDetents = (detents: ScreenOptions["sheetAllowedDetents"]): Array<number> | undefined => {
  if (detents === undefined) return undefined
  if (detents !== "fitToContents" && detents.every((detent) => typeof detent === "number")) {
    return [...(detents as ReadonlyArray<number>)]
  }
  const count = detents === "fitToContents" ? 1 : detents.length
  return Array.from({ length: count }, (_, index) => (index + 1) / (count + 1))
}

export const sameDetents = (a: ReadonlyArray<number> | undefined, b: ReadonlyArray<number> | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.length === b.length && a.every((value, i) => value === b[i]))

// How far the screen's content reaches, in points from the screen's top:
// the top inset (iOS's title bar) plus the content, not the bottom inset.
const contentBottom = (screen: NitroNode): number => {
  let bottom = 0
  for (const child of screen.children) {
    if (child.view === undefined) continue
    const frame = child.view.getFrame()
    bottom = Math.max(bottom, frame.y + frame.height)
  }
  return Math.ceil(bottom)
}

const nativeDetent = (detent: SheetDetent): NativeDetent =>
  typeof detent === "number" ? { kind: "fraction", value: detent } : { kind: "height", value: detent.height }

export const configuration = (options: ScreenOptions, screen: NitroNode): SheetConfiguration => {
  const allowed = options.sheetAllowedDetents
  // Without detents, UIKit's own default (full height); Android's nitro-ui default is half and full.
  const detents: Array<NativeDetent> = allowed === "fitToContents"
    ? [{ kind: "content", value: Math.max(1, contentBottom(screen)) }]
    : (allowed === undefined || allowed.length === 0 ? [1] : allowed).map(nativeDetent)
  const undimmed = options.sheetLargestUndimmedDetentIndex
  return {
    detents,
    selectedDetentIndex: options.sheetSelectedDetentIndex,
    largestUndimmedDetentIndex: undimmed === undefined || undimmed === "none"
      ? -1
      : undimmed === "last"
      ? detents.length - 1
      : undimmed,
    expandsWhenScrolledToEdge: options.sheetExpandsWhenScrolledToEdge ?? true,
    edgeAttachedInCompactHeight: options.sheetEdgeAttachedInCompactHeight ?? false,
    dismissible: options.sheetDismissible ?? true
  }
}

/** One modal screen's link to its sheet. */
export interface Sheet {
  readonly native: NavigationSheet
  /** What was last sent, to send only changes. */
  sent: string | undefined
}

export const make = (controller: ViewController, node: NitroNode): Sheet => {
  const native = new NavigationSheet()
  native.attach(controller)
  // Reads the handler at event time, so a re-render's new handler wins.
  native.setOnDetentChange((index) => {
    const events = node.events
    const handler = events?.handlers.sheetDetentChange
    if (handler !== undefined) events!.dispatch("sheetDetentChange", handler, { index })
  })
  native.setOnDismissAttempt(() => {
    const events = node.events
    const handler = events?.handlers.sheetDismissAttempt
    if (handler !== undefined) events!.dispatch("sheetDismissAttempt", handler, {})
  })
  return { native, sent: undefined }
}

export const dispose = (sheet: Sheet): void => {
  sheet.native.setOnDetentChange(undefined)
  sheet.native.setOnDismissAttempt(undefined)
  sheet.native.detach()
}
