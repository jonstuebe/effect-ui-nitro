// `h.scrollView`: the builder and its types. The host side, a port of
// nitro-ui's ScrollView (components/ScrollView.tsx), is in ScrollViewHost.ts.
import { View } from "@effect/ui"
import type { ScrollViewProps } from "nitro-ui-renderer"
import type { NitroNode } from "../NitroHost"
import type * as NitroUi from "../NitroUi"
import { vocabularyName } from "./Extension"
import type { Themed } from "../Color"

/** nitro-ui's ScrollView props, plus the axis to scroll along. */
export type ScrollProps =
  & Pick<
    ScrollViewProps,
    | "showsVerticalScrollIndicator"
    | "showsHorizontalScrollIndicator"
    | "contentInsetAdjustmentBehavior"
    | "isNestedScrollingEnabled"
  >
  & {
    /** Scrolls sideways: lays the content out in a row. Defaults to false. */
    readonly horizontal?: boolean
  }

export interface Point {
  readonly x: number
  readonly y: number
}
export interface Size {
  readonly width: number
  readonly height: number
}

/** What `scroll` reports, in points. */
export interface ScrollPayload {
  /** The scroll offset: how far the content has moved up and left. */
  readonly offset: Point
  /** The size of the content. */
  readonly contentSize: Size
  /** The size of the visible area. */
  readonly layoutSize: Size
}

export interface ScrollViewEvents extends NitroUi.Events {
  /** The offset changed, from a drag, a fling or a layout change. At most once per frame. */
  readonly scroll: ScrollPayload
}

type NoTextInput<Msg> =
  | View.Node<Msg, unknown>
  | View.Element<Msg, unknown>
  | View.Child<Msg, unknown>
  | View.Outlet
  | View.ElementBuilder<Msg, unknown, any, any>
  | false
  | null
  | undefined

export class ScrollViewElement<
  out Msg,
  out R = never,
  in out E = ScrollViewEvents,
  out Tag extends string = string
> extends View.ElementBuilder<Msg, R, E, NitroNode, Tag> {
  declare readonly "~With"?: ScrollViewElement<Msg, R | this["~Add"], E, Tag>

  /** The scroll view's own layout. `flex: 1` unless you say otherwise. */
  layout(layout: NitroUi.Layout): this {
    return this.prop("layout", layout)
  }

  style(style: Themed<NitroUi.Style>): this {
    return this.prop("style", style)
  }

  /** Layout of the content that scrolls: padding, gap, alignment. */
  contentLayout(layout: NitroUi.Layout): this {
    return this.prop("contentLayout", layout)
  }

  scrollProps(props: ScrollProps): this {
    return this.prop("scrollProps", props)
  }

  children<This, const C extends ReadonlyArray<NoTextInput<Msg> | ReadonlyArray<NoTextInput<Msg>>>>(
    this: This,
    ...inputs: C
  ): View.WithRequirements<This, View.Requirements<C[number]>>
  children(...inputs: ReadonlyArray<View.Input<Msg, unknown>>): unknown {
    return View.withNoTextContent(this, inputs, vocabularyName)
  }
}
