// `h.list`: the builder and its types. The host side, a port of nitro-ui's
// recycling native List (components/List), is in ListHost.ts.
//
// Effect UI renders a row element per item (keyed by the item's key), so
// the model, messages and diffing stay ordinary. Only the cells on screen
// hold a row: UIKit creates and recycles a screenful of cells, and rows
// off screen are not in the native view tree.
import { View } from "@effect/ui"
import type { ListProps } from "nitro-ui-renderer"
import type { NitroNode } from "../NitroHost"
import type * as NitroUi from "../NitroUi"
import { vocabularyName } from "./Extension"
import type { Themed } from "../Color"

/** nitro-ui's List props that aren't about data. */
export type ListOptions =
  & Pick<
    ListProps<unknown>,
    | "horizontal"
    | "estimatedItemSize"
    | "contentPadding"
    | "showsVerticalScrollIndicator"
    | "showsHorizontalScrollIndicator"
  >
  & {
    /**
     * Sends `endReached` once native binds a row this close to the end:
     * 0, the default, waits for the last row.
     */
    readonly endReachedThreshold?: number
    /** Shows the pull-to-refresh spinner. Needs a `refresh` handler. */
    readonly refreshing?: boolean
    /** Tint of the pull-to-refresh spinner. */
    readonly refreshTintColor?: NonNullable<ListProps<unknown>["refreshControl"]>["tintColor"]
  }

export interface EndReachedPayload {
  /** How many items the list had when its end came into view. */
  readonly itemCount: number
}

export interface RefreshPayload {}

export interface ListEvents extends NitroUi.Events {
  /** Native bound one of the last rows. Once per item count. */
  readonly endReached: EndReachedPayload
  /** The user pulled to refresh. Set `refreshing` until it's done. */
  readonly refresh: RefreshPayload
}

type RowContent<Msg> =
  | View.Node<Msg, unknown>
  | View.Element<Msg, unknown>
  | View.Child<Msg, unknown>
  | View.ElementBuilder<Msg, unknown, any, any>

/** The element wrapping each rendered item. Not on `h`: `items` makes them. */
export class ListRowElement<out Msg> extends View.ElementBuilder<Msg, never, NitroUi.Events, NitroNode, "listRow"> {
  children(...inputs: ReadonlyArray<View.Input<Msg, unknown>>): this {
    return View.withNoTextContent(this, inputs, vocabularyName)
  }
}

const row = new ListRowElement<any>("listRow")

export class ListElement<
  out Msg,
  out R = never,
  in out E = ListEvents,
  out Tag extends string = string
> extends View.ElementBuilder<Msg, R, E, NitroNode, Tag> {
  declare readonly "~With"?: ListElement<Msg, R | this["~Add"], E, Tag>

  /** The list's own layout. `flex: 1` unless you say otherwise. */
  layout(layout: NitroUi.Layout): this {
    return this.prop("layout", layout)
  }

  style(style: Themed<NitroUi.Style>): this {
    return this.prop("style", style)
  }

  /** `horizontal` is read once, when the list is created: change its key to switch. */
  listProps(props: Themed<ListOptions>): this {
    return this.prop("listProps", props)
  }

  /**
   * One row per item, in order. `key` names an item among the others and
   * must be unique; `render` draws it.
   */
  items<This, A, const C extends RowContent<Msg>>(
    this: This,
    items: ReadonlyArray<A>,
    options: {
      readonly key: (item: A, index: number) => string
      readonly render: (item: A, index: number) => C
    }
  ): View.WithRequirements<This, View.Requirements<C>>
  items<A>(
    items: ReadonlyArray<A>,
    options: {
      readonly key: (item: A, index: number) => string
      readonly render: (item: A, index: number) => RowContent<Msg>
    }
  ): unknown {
    const seen = new Set<string>()
    const rows = items.map((item, index) => {
      const key = options.key(item, index)
      if (seen.has(key)) throw new Error(`h.list: two items have the key "${key}"`)
      seen.add(key)
      return row.key(key).prop("rowKey", key).children(options.render(item, index))
    })
    return View.withNoTextContent(this, rows, vocabularyName)
  }
}
