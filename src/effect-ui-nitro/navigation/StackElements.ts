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

/**
 * A screen's options, typed from nitro-ui-navigation's own
 * `StackNavigationOptions`, plus `largeTitle`.
 */
export interface ScreenOptions extends
  Pick<
    StackNavigationOptions,
    | "title"
    | "headerShown"
    | "headerTintColor"
    | "presentation"
    | "sharedElementId"
    | "sheetAllowedDetents"
    | "sheetInitialDetentIndex"
    | "sheetGrabberVisible"
    | "sheetCornerRadius"
  >
{
  /** Shows the title as an iOS large title. Defaults to false. */
  readonly largeTitle?: boolean
  /**
   * The screen's own background, behind the safe-area padding too. A sheet
   * needs one: on iOS 26 see-through sheet content shows the system glass.
   */
  readonly background?: StackNavigationOptions["headerTintColor"]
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
> extends View.ElementBuilder<Msg, R, {}, NitroNode, typeof screenTag> {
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
