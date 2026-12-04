// Haptic feedback as Commands: each tap issues one, and once it's sent the
// demo says which, as text. Simulators and most emulators don't vibrate, so
// that line is how to check a tap there. The native side is nitro-ui-haptics.
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import * as Haptics from "../effect-ui-nitro/Haptics"
import * as NitroUi from "../effect-ui-nitro/NitroUi"

const HapticsDemoMessage = UiSchema.TaggedEnum({
  ClickedImpact: { style: Haptics.ImpactFeedbackStyle },
  ClickedNotification: { type: Haptics.NotificationFeedbackType },
  ClickedSelection: {},
  CompletedImpact: { style: Haptics.ImpactFeedbackStyle },
  CompletedNotification: { type: Haptics.NotificationFeedbackType },
  CompletedSelection: {}
})

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg) =>
  h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill })
    .on("press", onPress)
    .children(h.text.typography({ fontSize: 17, color: Color.system.blue }).children(label))

const Section = <Msg>(h: NitroUi.H<Msg>, title: string) =>
  h.text.layout({ marginTop: 8 }).typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(title)

export const HapticsDemo = NitroUi.component({
  name: "HapticsDemo",
  // `sent` counts every feedback, so a repeated tap still changes the screen.
  model: Schema.Struct({ last: Schema.String, sent: Schema.Number }),
  message: HapticsDemoMessage
}).make({
  init: () => ({ last: "", sent: 0 }),
  update: {
    ClickedImpact: ($, { style }) =>
      $.run(Haptics.Impact.make({ style }).pipe(Command.as(HapticsDemoMessage.CompletedImpact({ style })))),
    ClickedNotification: ($, { type }) =>
      $.run(Haptics.Notification.make({ type }).pipe(Command.as(HapticsDemoMessage.CompletedNotification({ type })))),
    ClickedSelection: ($) =>
      $.run(Haptics.Selection.make().pipe(Command.as(HapticsDemoMessage.CompletedSelection()))),
    CompletedImpact: ($, { style }) => $.evolve({ last: `impact (${style})`, sent: (n) => n + 1 }),
    CompletedNotification: ($, { type }) => $.evolve({ last: `notification (${type})`, sent: (n) => n + 1 }),
    CompletedSelection: ($) => $.evolve({ last: "selection", sent: (n) => n + 1 })
  },
  view: (h, { last, sent }) =>
    h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "UIKit's feedback generators on iOS, the system's touch feedback on Android. Haptics can't fail: a device without them does nothing."
        ),
        h.text.typography({ fontSize: 17 }).children(sent === 0 ? "Nothing sent yet." : `Sent ${last} (#${sent})`),
        Section(h, "IMPACT"),
        ...Haptics.ImpactFeedbackStyle.literals.map((style) =>
          Button(h, `Impact: ${style}`, HapticsDemoMessage.ClickedImpact({ style }))
        ),
        Section(h, "NOTIFICATION"),
        ...Haptics.NotificationFeedbackType.literals.map((type) =>
          Button(h, `Notification: ${type}`, HapticsDemoMessage.ClickedNotification({ type }))
        ),
        Section(h, "SELECTION"),
        Button(h, "Selection", HapticsDemoMessage.ClickedSelection())
      )
    )
})
