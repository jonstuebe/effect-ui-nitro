// The two elements of the stack navigator: `NavStack(h)`, which holds the
// native UINavigationController, and `NavScreen(h)`, one screen in it.
// Like `Html.customElement`, each takes the view's `h` to fix the message
// type, so the NitroUi vocabulary's `Tags` stay as they are.
import { View } from "@effect/ui"
import type { StackNavigationOptions } from "nitro-ui-navigation"
import type { NitroNode } from "../NitroHost"
import * as NitroUi from "../NitroUi"
// Registers the two tags' host handling.
import { screenTag, stackTag } from "./StackHost"
import type { Themed } from "../Color"

/** Payload of a stack's `pop` event. */
export interface PopPayload {
  /** How many screens the native back button or back swipe removed from the top. */
  readonly count: number
}

export interface StackEvents {
  /**
   * The user went back natively (back button, edge swipe, sheet swipe-down).
   * The native stack has already removed `count` screens; remove the same
   * from the model, for example with `Stack.popped(count)`.
   */
  readonly pop: PopPayload
}

/** Payload of a screen's `sheetDetentChange` event. */
export interface SheetDetentPayload {
  /** The index into `sheetAllowedDetents` the person dragged the sheet to. */
  readonly index: number
}

export interface ScreenEvents {
  /**
   * The person dragged the screen's sheet to another detent. Only drags
   * report; a `sheetSelectedDetentIndex` change doesn't.
   */
  readonly sheetDetentChange: SheetDetentPayload
  /**
   * The person tried to close a sheet with `sheetDismissible: false`: a
   * swipe down, a tap outside it, or Android's Back.
   */
  readonly sheetDismissAttempt: {}
}

/**
 * A height a sheet can rest at: a fraction of the tallest a sheet can be
 * (0 to 1), or a fixed height in points, not counting the bottom inset.
 */
export type SheetDetent = number | { readonly height: number }

/**
 * A screen's options, typed from nitro-ui-navigation's own
 * `StackNavigationOptions`, plus `largeTitle` and the sheet options it
 * doesn't have (the app-local `NavigationSheet` module sets those).
 */
export interface ScreenOptions extends
  Pick<
    StackNavigationOptions,
    | "title"
    | "headerShown"
    | "headerTintColor"
    | "presentation"
    | "sharedElementId"
    | "sheetInitialDetentIndex"
    | "sheetGrabberVisible"
    | "sheetCornerRadius"
  >
{
  /** Shows the title as an iOS large title. Defaults to false. */
  readonly largeTitle?: boolean
  /**
   * iOS: lays the content out under the navigation bar and home indicator
   * instead of inside the safe area. For a screen filled by a scroll view:
   * its automatic content insets keep it clear of the bars, it scrolls under
   * them, and a large title follows it. Defaults to false; Android ignores it.
   */
  readonly contentUnderBars?: boolean
  /**
   * The screen's own background, behind the safe-area padding too. A sheet
   * needs one: on iOS 26 see-through sheet content shows the system glass.
   */
  readonly background?: StackNavigationOptions["headerTintColor"]
  /**
   * Heights a modal sheet rests at, lowest first (Android allows at most 3),
   * or `"fitToContents"`: one detent as tall as the screen's content, which
   * then must not flex. Defaults to full height on iOS, and half and full
   * on Android.
   */
  readonly sheetAllowedDetents?: ReadonlyArray<SheetDetent> | "fitToContents"
  /**
   * The detent the sheet rests at, kept in the model: a change moves the
   * sheet there, animated. Update it from `sheetDetentChange` so a drag
   * doesn't put the two out of step. Also the opening detent, unless
   * `sheetInitialDetentIndex` is set.
   */
  readonly sheetSelectedDetentIndex?: number
  /**
   * Detents up to this one leave the screen behind undimmed and usable.
   * Defaults to `"none"`: every detent dims it.
   */
  readonly sheetLargestUndimmedDetentIndex?: number | "none" | "last"
  /**
   * Whether scrolling content at its top edge moves the sheet to another
   * detent instead. Defaults to true. On Android, false also stops content
   * scrolling from pulling the sheet down.
   */
  readonly sheetExpandsWhenScrolledToEdge?: boolean
  /**
   * iOS only: in compact height (an iPhone in landscape), keeps the sheet
   * attached to the bottom edge instead of full screen. Defaults to false.
   * Android's sheets are always attached to the bottom edge.
   */
  readonly sheetEdgeAttachedInCompactHeight?: boolean
  /**
   * Whether a swipe down, a tap outside or Android's Back closes the sheet.
   * Defaults to true. When false, those send `sheetDismissAttempt`; close
   * the sheet from the model.
   */
  readonly sheetDismissible?: boolean
}

/** A screen's content: elements and components, never bare text. */
export type ScreenContent<Msg> =
  | View.Element<Msg, unknown>
  | View.Child<Msg, unknown>
  | View.ElementBuilder<Msg, unknown, any, any>
  | false
  | null
  | undefined

export class ScreenElement<
  out Msg,
  out R = never
> extends View.ElementBuilder<Msg, R, ScreenEvents, NitroNode, typeof screenTag> {
  declare readonly "~With"?: ScreenElement<Msg, R | this["~Add"]>

  /** The navigation bar and presentation options for this screen. */
  options(options: Themed<ScreenOptions>): this {
    return this.prop("options", options)
  }

  children<This, const C extends ReadonlyArray<ScreenContent<Msg> | ReadonlyArray<ScreenContent<Msg>>>>(
    this: This,
    ...inputs: C
  ): View.WithRequirements<This, View.Requirements<C[number]>>
  children(...inputs: ReadonlyArray<View.Input<Msg, unknown>>): unknown {
    return View.withNoTextContent(this, inputs, NitroUi.vocabulary)
  }
}

export class StackElement<
  out Msg,
  out R = never
> extends View.ElementBuilder<Msg, R, StackEvents, NitroNode, typeof stackTag> {
  declare readonly "~With"?: StackElement<Msg, R | this["~Add"]>

  layout(layout: NitroUi.Layout): this {
    return this.prop("layout", layout)
  }

  /** Screens, bottom first. Key each one so a pop removes the right screen. */
  children<This, const C extends ReadonlyArray<ScreenElement<Msg, any>>>(
    this: This,
    ...screens: C
  ): View.WithRequirements<This, View.Requirements<C[number]>>
  children(...inputs: ReadonlyArray<View.Input<Msg, unknown>>): unknown {
    return View.withNoTextContent(this, inputs, NitroUi.vocabulary)
  }
}

/** A native navigation stack. Its children are `NavScreen`s. */
export const NavStack = <Msg>(_h: NitroUi.H<Msg>): StackElement<Msg> => new StackElement<Msg>(stackTag)

/** One screen of a `NavStack`. */
export const NavScreen = <Msg>(_h: NitroUi.H<Msg>): ScreenElement<Msg> => new ScreenElement<Msg>(screenTag)
