// Compile-time checks for `h.textInput` and the keyboard Subscription. Each
// `@ts-expect-error` line must fail to type-check, or tsc reports it unused.
import { UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Keyboard from "../effect-ui-nitro/Keyboard"
import type * as NitroUi from "../effect-ui-nitro/NitroUi"

const Message = UiSchema.TaggedEnum({
  Typed: { text: Schema.String },
  Focused: {},
  Submitted: { text: Schema.String },
  ChangedInset: { inset: Schema.Number }
})
type Message = typeof Message.Type

declare const h: NitroUi.H<Message>

// The well-typed uses.
h.textInput
  .value("Ada")
  .placeholder("Name")
  .secureTextEntry()
  .keyboardType("email-address")
  .returnKeyType("next")
  .autoCapitalize("none")
  .autoCorrect(false)
  .multiline(false)
  .layout({ marginTop: 8 })
  .on("change", ({ text, selectedTextRange }) => {
    const start: number | undefined = selectedTextRange?.start
    void start
    return Message.Typed({ text })
  })
  .on("focus", Message.Focused())
  .on("submit", ({ text }) => Message.Submitted({ text }))
Keyboard.onKeyboardInset((inset) => Message.ChangedInset({ inset }))

// @ts-expect-error value is the text, a string
h.textInput.value(42)
// @ts-expect-error the keyboard type comes from UIKeyboardType's list
h.textInput.keyboardType("emoji")
// @ts-expect-error the return key comes from UIReturnKeyType's list
h.textInput.returnKeyType("enter")
// @ts-expect-error autoCapitalize takes a mode, not a boolean
h.textInput.autoCapitalize(true)
// @ts-expect-error an input has no children
h.textInput.children("hello")
// @ts-expect-error an input has no press event
h.textInput.on("press", Message.Focused())
// @ts-expect-error there is no `input` event, only `change`
h.textInput.on("input", Message.Focused())
// @ts-expect-error the change payload has `text`, not `value`
h.textInput.on("change", ({ value }) => Message.Typed({ text: value }))
// @ts-expect-error focus carries no text
h.textInput.on("focus", ({ text }) => Message.Typed({ text }))
// @ts-expect-error the handler must return this component's message
h.textInput.on("change", ({ text }) => text)
// @ts-expect-error layout takes nitro-ui's layout props
h.textInput.layout({ height: "tall" })
// @ts-expect-error the inset is a number
Keyboard.onKeyboardInset((inset: string) => Message.Typed({ text: inset }))
