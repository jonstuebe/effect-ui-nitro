// The element vocabulary: what `h` offers inside a NitroUi component's view.
// It mirrors the shape of `@effect/ui-native`'s `Native` module, trimmed to
// two tags. Prop types come straight from nitro-ui's own TypeScript types.
import { Component, View } from "@effect/ui"
import { Context } from "effect"
import type { SharedStyleProps, TextProps, ViewProps } from "nitro-ui-renderer"
import type { NitroNode } from "./NitroHost"
import * as Image from "./elements/Image"
import { ListElement, type ListEvents } from "./elements/List"
import { ScrollViewElement, type ScrollViewEvents } from "./elements/ScrollView"
import { TextInputElement, type TextInputEvents } from "./elements/TextInput"
import type { Themed } from "./Color"

/** nitro-ui's layout props (flex, padding, margins...). */
export type Layout = NonNullable<ViewProps["layout"]>
/** nitro-ui's basic style props (background, cornerRadius, opacity...). */
export type Style = SharedStyleProps
/** nitro-ui's `Text` typography props. */
export type Typography = Pick<
  TextProps,
  | "fontSize"
  | "fontWeight"
  | "color"
  | "textAlign"
  | "lineHeight"
  | "numberOfLines"
  | "ellipsizeMode"
  | "font"
>

export interface PressPayload {}

export interface Events {
  /** A tap, from a nitro-ui `TapGestureRecognizer`. */
  readonly press: PressPayload
}

/** Children a `view` accepts: elements and components, never bare text. */
type NoTextInput<Msg> =
  | View.Element<Msg, unknown>
  | View.Child<Msg, unknown>
  | View.Outlet
  | View.ElementBuilder<Msg, unknown, any, any>
  | false
  | null
  | undefined
  | ReadonlyArray<
    | View.Element<Msg, unknown>
    | View.Child<Msg, unknown>
    | View.Outlet
    | View.ElementBuilder<Msg, unknown, any, any>
    | false
    | null
    | undefined
  >

export class ViewElement<
  out Msg,
  out R = never,
  in out E = Events,
  out Tag extends string = string
> extends View.ElementBuilder<Msg, R, E, NitroNode, Tag> {
  declare readonly "~With"?: ViewElement<Msg, R | this["~Add"], E, Tag>

  layout(layout: Layout): this {
    return this.prop("layout", layout)
  }

  style(style: Themed<Style>): this {
    return this.prop("style", style)
  }

  children<This, const C extends ReadonlyArray<NoTextInput<Msg>>>(
    this: This,
    ...inputs: C
  ): View.WithRequirements<This, View.Requirements<C[number]>>
  children(...inputs: ReadonlyArray<View.Input<Msg, unknown>>): unknown {
    return View.withNoTextContent(this, inputs, vocabulary)
  }
}

export class TextElement<
  out Msg,
  out R = never,
  in out E = Events,
  out Tag extends string = string
> extends View.ElementBuilder<Msg, R, E, NitroNode, Tag> {
  declare readonly "~With"?: TextElement<Msg, R | this["~Add"], E, Tag>

  layout(layout: Layout): this {
    return this.prop("layout", layout)
  }

  style(style: Themed<Style>): this {
    return this.prop("style", style)
  }

  typography(typography: Themed<Typography>): this {
    return this.prop("typography", typography)
  }

  children<This, const C extends ReadonlyArray<View.Input<Msg, unknown>>>(
    this: This,
    ...inputs: C
  ): View.WithRequirements<This, View.Requirements<C[number]>>
  children(...inputs: ReadonlyArray<View.Input<Msg, unknown>>): unknown {
    return View.withContent(this, inputs)
  }
}

export interface Tags<Msg> {
  readonly view: View.Shorthand<ViewElement<Msg, never, Events, "view">>
  readonly text: View.Shorthand<TextElement<Msg, never, Events, "text">>
  readonly scrollView: View.Shorthand<ScrollViewElement<Msg, never, ScrollViewEvents, "scrollView">>
  readonly list: ListElement<Msg, never, ListEvents, "list">
  readonly image: Image.ImageElement<Msg, never, Image.ImageEvents, "image">
  readonly textInput: TextInputElement<Msg, never, TextInputEvents, "textInput">
}

/** Operations a Command can run on a mounted node. */
export class Host extends Context.Service<Host, {
  readonly measure: (node: NitroNode) => {
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
  } | undefined
}>()("effect-ui-nitro/NitroUi/Host") {}

/** The type-level vocabulary. Mounting a NitroUi root requires `Host`. */
export interface Elements extends View.Elements {
  readonly Tags: Tags<this["Msg"]>
  readonly Host: Host
}

/** The view helper for plain view functions, such as a Button. */
export type H<Msg> = Tags<Msg>

export const name = "nitro"

export const tags = {
  view: View.shorthand(new ViewElement("view")),
  text: View.shorthand(new TextElement("text")),
  image: Image.image,
  scrollView: View.shorthand(new ScrollViewElement("scrollView")),
  list: new ListElement("list"),
  textInput: new TextInputElement("textInput")
}

export const vocabulary: View.Vocabulary<Elements> = {
  name,
  tags,
  textParents: ["text"]
}

/** `Html.component`, for nitro-ui. */
export const component: Component.Define<Elements> = Component.withElements(vocabulary)
