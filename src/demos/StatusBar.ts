// The status bar as part of the view: this screen mounts a `StatusBar`
// element built from its Model, so tapping a style or Hide is just a Model
// change. Going back to the demo list unmounts it, and the list's default
// returns. The native side is Modules/StatusBar.
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import * as NitroEnvironment from "../effect-ui-nitro/NitroEnvironment"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import * as StatusBar from "../effect-ui-nitro/StatusBar"

const StatusBarDemoMessage = UiSchema.TaggedEnum({
  PickedStyle: { style: StatusBar.Style },
  PickedAnimation: { animation: StatusBar.Animation },
  ToggledHidden: {},
  ToggledInner: {},
  ClickedCommandDark: {},
  ClickedCommandHide: {},
  CommandSucceeded: { label: Schema.String },
  CommandFailed: { label: Schema.String, reason: Schema.String },
  ChangedColorScheme: { colorScheme: NitroEnvironment.ColorSchemeSchema }
})

const styles = StatusBar.Style.literals
const animations = StatusBar.Animation.literals

// Without `onPress`, the button is dimmed and does nothing. `selected` adds a check mark.
const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg | undefined, selected = false) => {
  const box = h.view
    .layout({ flex: 1, paddingVertical: 12, paddingHorizontal: 12, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill, opacity: onPress === undefined ? 0.5 : 1 })
  return (onPress === undefined ? box : box.on("press", onPress))
    .children(
      h.text.typography({ fontSize: 17, color: Color.system.blue, fontWeight: selected ? "semibold" : "regular" })
        .children(selected ? `✓ ${label}` : label)
    )
}

const Row = <Msg>(h: NitroUi.H<Msg>, ...buttons: ReadonlyArray<ReturnType<typeof Button<Msg>>>) =>
  h.view.layout({ flexDirection: "row", gap: 8 }).children(...buttons)

const Caption = <Msg>(h: NitroUi.H<Msg>, text: string) =>
  h.text.layout({ marginTop: 8 }).typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(text)

const title = (word: string) => word[0]!.toUpperCase() + word.slice(1)

const contentName = (content: "light" | "dark") => content === "light" ? "light content (white)" : "dark content (black)"

export const StatusBarDemo = NitroUi.component({
  name: "StatusBarDemo",
  model: Schema.Struct({
    style: StatusBar.Style,
    hidden: Schema.Boolean,
    animation: StatusBar.Animation,
    inner: Schema.Boolean,
    colorScheme: NitroEnvironment.ColorSchemeSchema,
    command: Schema.String
  }),
  message: StatusBarDemoMessage
}).make({
  init: () => ({
    style: "auto" as const,
    hidden: false,
    animation: "fade" as const,
    inner: false,
    colorScheme: "light" as const,
    command: "No Command yet."
  }),
  update: {
    PickedStyle: ($, { style }) => $.evolve({ style: () => style }),
    PickedAnimation: ($, { animation }) => $.evolve({ animation: () => animation }),
    ToggledHidden: ($) => $.evolve({ hidden: (hidden) => !hidden }),
    ToggledInner: ($) => $.evolve({ inner: (inner) => !inner }),
    // The escape hatch: applied at once, over the elements until one of them changes.
    ClickedCommandDark: ($) =>
      $.run(StatusBar.SetStyle.make({ style: "dark", animated: true }).pipe(Command.match({
        onSuccess: () => StatusBarDemoMessage.CommandSucceeded({ label: "SetStyle dark" }),
        onFailure: ({ reason }) => StatusBarDemoMessage.CommandFailed({ label: "SetStyle dark", reason })
      }))),
    ClickedCommandHide: ($) =>
      $.run(StatusBar.SetHidden.make({ hidden: true, animation: $.model.animation }).pipe(Command.match({
        onSuccess: () => StatusBarDemoMessage.CommandSucceeded({ label: "SetHidden true" }),
        onFailure: ({ reason }) => StatusBarDemoMessage.CommandFailed({ label: "SetHidden true", reason })
      }))),
    CommandSucceeded: ($, { label }) => $.evolve({ command: () => `${label}: done.` }),
    CommandFailed: ($, { label, reason }) => $.evolve({ command: () => `${label} failed: ${reason}` }),
    ChangedColorScheme: ($, { colorScheme }) => $.evolve({ colorScheme: () => colorScheme })
  },
  subscriptions: () => [
    NitroEnvironment.onColorScheme((colorScheme) => StatusBarDemoMessage.ChangedColorScheme({ colorScheme }))
  ],
  view: (h, model) => {
    const content = StatusBar.resolveStyle(model.inner ? "light" : model.style, model.colorScheme)
    const asked = model.hidden
      ? `Hidden (${model.animation}).`
      : `Shown, ${contentName(content)}${model.inner ? ", from the inner element" : ""}.`
    return h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      // This screen's request. Being in the view is what applies it.
      StatusBar.StatusBar(h).style(model.style).hidden(model.hidden).animation(model.animation),
      // Mounted later, so it wins for the field it sets (style) while it's here.
      model.inner && StatusBar.StatusBar(h).style("light"),
      h.view.layout({ padding: 20, gap: 8 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "This screen's status bar comes from a StatusBar element in its view. Go back and the demo list's default returns."
        ),
        Caption(h, "Style"),
        Row(h, ...styles.map((style) =>
          Button(h, title(style), StatusBarDemoMessage.PickedStyle({ style }), model.style === style)
        )),
        Caption(h, "Show/hide animation (iOS; Android uses its own)"),
        Row(h, ...animations.map((animation) =>
          Button(h, title(animation), StatusBarDemoMessage.PickedAnimation({ animation }), model.animation === animation)
        )),
        Caption(h, "Visibility"),
        Row(h, Button(h, model.hidden ? "Show" : "Hide", StatusBarDemoMessage.ToggledHidden())),
        Caption(h, "A second element, mounted after this screen's"),
        Row(h, Button(h, model.inner ? "Unmount inner (light)" : "Mount inner (light)", StatusBarDemoMessage.ToggledInner())),
        Caption(h, "Commands: apply now, until the next element change"),
        Row(
          h,
          Button(h, "Dark now", StatusBarDemoMessage.ClickedCommandDark()),
          Button(h, "Hide now", StatusBarDemoMessage.ClickedCommandHide())
        ),
        h.text.layout({ marginTop: 16 }).typography({ fontSize: 15 }).children(`Elements ask for: ${asked}`),
        h.text.typography({ fontSize: 15 }).children(`Color scheme: ${model.colorScheme}.`),
        h.text.typography({ fontSize: 15 }).children(model.command)
      )
    )
  }
})
