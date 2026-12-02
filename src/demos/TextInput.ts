// A sign-in form: two controlled inputs, a submit button, the submitted
// values, and a bottom padding that follows the keyboard.
import { UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Keyboard from "../effect-ui-nitro/Keyboard"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import * as Color from "../effect-ui-nitro/Color"

export const SignInMessage = UiSchema.TaggedEnum({
  UpdatedName: { text: Schema.String },
  UpdatedPassword: { text: Schema.String },
  FocusedName: {},
  BlurredName: {},
  FocusedPassword: {},
  BlurredPassword: {},
  SubmittedName: {},
  SubmittedPassword: {},
  ClickedSignIn: {},
  ChangedKeyboardInset: { inset: Schema.Number }
})

const Field = Schema.Literals(["none", "name", "password"])

export const SignInModel = Schema.Struct({
  name: Schema.String,
  password: Schema.String,
  focused: Field,
  keyboardInset: Schema.Number,
  submitted: Schema.NullOr(Schema.Struct({ name: Schema.String, password: Schema.String }))
})

const fieldLayout = { marginTop: 12, paddingHorizontal: 14, borderWidth: 1 } as const
const fieldStyle = (focused: boolean) => ({
  cornerRadius: 10,
  background: Color.system.secondaryBackground,
  borderColor: focused ? Color.system.blue : Color.system.separator
})

export const SignIn = NitroUi.component({
  name: "SignIn",
  model: SignInModel,
  message: SignInMessage
}).make({
  init: () => ({ name: "", password: "", focused: "none", keyboardInset: 0, submitted: null }),
  update: {
    // The Model owns the text: a name with a digit in it is refused, and the
    // input shows the Model's text again.
    UpdatedName: ($, { text }) => /\d/.test(text) ? $.model : $.evolve({ name: text }),
    UpdatedPassword: ($, { text }) => $.evolve({ password: text }),
    FocusedName: ($) => $.evolve({ focused: "name" }),
    BlurredName: ($) => $.model.focused === "name" ? $.evolve({ focused: "none" }) : $.model,
    FocusedPassword: ($) => $.evolve({ focused: "password" }),
    BlurredPassword: ($) => $.model.focused === "password" ? $.evolve({ focused: "none" }) : $.model,
    SubmittedName: ($) => $.run(Keyboard.DismissKeyboard.make()),
    SubmittedPassword: ($) =>
      $.evolve({ submitted: { name: $.model.name, password: $.model.password } })
        .run(Keyboard.DismissKeyboard.make()),
    ClickedSignIn: ($) =>
      $.evolve({ submitted: { name: $.model.name, password: $.model.password } })
        .run(Keyboard.DismissKeyboard.make()),
    ChangedKeyboardInset: ($, { inset }) => $.evolve({ keyboardInset: inset })
  },
  subscriptions: () => [
    Keyboard.onKeyboardInset((inset) => SignInMessage.ChangedKeyboardInset({ inset }))
  ],
  view: (h, model) =>
    h.view
      .layout({ flex: 1, paddingTop: 80, paddingHorizontal: 24, paddingBottom: 24 + model.keyboardInset })
      .children(
        h.text.typography({ fontSize: 28, fontWeight: "bold" }).children("Sign in"),
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          model.submitted === null
            ? "Nothing submitted yet."
            : `Submitted: ${model.submitted.name} / ${model.submitted.password}`
        ),
        h.text.typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(
          `Focused: ${model.focused} · keyboard inset: ${Math.round(model.keyboardInset)}`
        ),
        // The form sits at the bottom, where the keyboard would cover it
        // without the inset padding.
        h.view.layout({ flex: 1 }),
        h.textInput
          .layout(fieldLayout)
          .style(fieldStyle(model.focused === "name"))
          .placeholder("Name (no digits)")
          .value(model.name)
          .autoCapitalize("words")
          .autoCorrect(false)
          .returnKeyType("done")
          .on("change", ({ text }) => SignInMessage.UpdatedName({ text }))
          .on("focus", SignInMessage.FocusedName())
          .on("blur", SignInMessage.BlurredName())
          .on("submit", SignInMessage.SubmittedName()),
        h.textInput
          .layout(fieldLayout)
          .style(fieldStyle(model.focused === "password"))
          .placeholder("Password")
          .value(model.password)
          .secureTextEntry()
          .autoCapitalize("none")
          .autoCorrect(false)
          .returnKeyType("go")
          .on("change", ({ text }) => SignInMessage.UpdatedPassword({ text }))
          .on("focus", SignInMessage.FocusedPassword())
          .on("blur", SignInMessage.BlurredPassword())
          .on("submit", SignInMessage.SubmittedPassword()),
        h.view
          .layout({ marginTop: 16, paddingVertical: 14, alignItems: "center" })
          .style({ cornerRadius: 12, background: Color.system.blue })
          .on("press", SignInMessage.ClickedSignIn())
          .children(h.text.typography({ fontSize: 17, fontWeight: "semibold", color: "#ffffff" }).children("Sign in"))
      )
})
