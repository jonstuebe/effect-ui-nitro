// `h.textInput`: nitro-ui's TextInput as an Effect UI element. The input is
// controlled: `value` comes from the Model, and each edit arrives as a
// `change` message. An edit the Model doesn't take is put back.
import { View } from "@effect/ui"
import type { AutoCapitalize, KeyboardType, ReturnKeyType } from "app-textinputtraits"
import type { TextInputChange } from "nitro-ui-renderer"
import type { NitroNode } from "../NitroHost"
import type { Layout, Style } from "../NitroUi"
import type { Themed } from "../Color"

export type { AutoCapitalize, KeyboardType, ReturnKeyType } from "app-textinputtraits"

/** nitro-ui's text snapshot: the whole text, the selection and any marked (composing) text. */
export type ChangePayload = Readonly<TextInputChange>

export interface FocusPayload {}

export interface BlurPayload {}

export interface SubmitPayload {
  /** The text when the return key was pressed. */
  readonly text: string
}

export interface TextInputEvents {
  /** The text changed, including provisional (marked) keyboard input. */
  readonly change: ChangePayload
  /** The selection or marked text changed, with or without a text edit. */
  readonly selectionChange: ChangePayload
  /** The input became first responder. */
  readonly focus: FocusPayload
  /** The input stopped being first responder. */
  readonly blur: BlurPayload
  /** The return key was pressed in a single-line input. */
  readonly submit: SubmitPayload
}

export class TextInputElement<
  out Msg,
  out R = never,
  in out E = TextInputEvents,
  out Tag extends string = string
> extends View.ElementBuilder<Msg, R, E, NitroNode, Tag> {
  declare readonly "~With"?: TextInputElement<Msg, R | this["~Add"], E, Tag>

  /** Layout props. Defaults to a height of 44, or 120 when multiline, as nitro-ui's TextInput. */
  layout(layout: Layout): this {
    return this.prop("layout", layout)
  }

  style(style: Themed<Style>): this {
    return this.prop("style", style)
  }

  /** The text shown, from the Model. Edits come back as `change`. */
  value(text: string): this {
    return this.prop("value", text)
  }

  /** The text shown while empty. */
  placeholder(text: string): this {
    return this.prop("placeholder", text)
  }

  /** Accepts newlines and scrolls vertically. Fixed at construction: change the key to change it. */
  multiline(multiline: boolean = true): this {
    return this.prop("multiline", multiline)
  }

  /** Hides the text, as for a password. Single-line inputs only. */
  secureTextEntry(secure: boolean = true): this {
    return this.prop("secureTextEntry", secure)
  }

  keyboardType(type: KeyboardType): this {
    return this.prop("keyboardType", type)
  }

  returnKeyType(type: ReturnKeyType): this {
    return this.prop("returnKeyType", type)
  }

  autoCapitalize(mode: AutoCapitalize): this {
    return this.prop("autoCapitalize", mode)
  }

  autoCorrect(autoCorrect: boolean): this {
    return this.prop("autoCorrect", autoCorrect)
  }
}

export const tag = "textInput"
