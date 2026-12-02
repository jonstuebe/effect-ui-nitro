// The share sheet as a Command: a tap issues `Share`, and the sheet's result
// comes back as a message. The native side is Modules/ShareSheet.
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import { Share } from "../effect-ui-nitro/Share"

const ShareDemoMessage = UiSchema.TaggedEnum({
  ClickedShareLink: {},
  ClickedShareText: {},
  ClickedShareNothing: {},
  CompletedShare: { completed: Schema.Boolean, target: Schema.optional(Schema.String) },
  FailedShare: { reason: Schema.String }
})

const Outcome = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal("None") }),
  Schema.Struct({ _tag: Schema.Literal("Shared"), target: Schema.optional(Schema.String) }),
  Schema.Struct({ _tag: Schema.Literal("Cancelled") }),
  Schema.Struct({ _tag: Schema.Literal("Failed"), reason: Schema.String })
])
type Outcome = typeof Outcome.Type

// Every share maps its result into this component's messages the same way.
const share = (args: Parameters<typeof Share.make>[0]) =>
  Share.make(args).pipe(Command.match({
    onSuccess: ({ completed, target }) => ShareDemoMessage.CompletedShare({ completed, target }),
    onFailure: ({ reason }) => ShareDemoMessage.FailedShare({ reason })
  }))

// Without `onPress`, the button is dimmed and does nothing.
const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg | undefined) => {
  const box = h.view
    .layout({ paddingVertical: 14, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill, opacity: onPress === undefined ? 0.5 : 1 })
  return (onPress === undefined ? box : box.on("press", onPress))
    .children(h.text.typography({ fontSize: 17, color: Color.system.blue }).children(label))
}

const describe = (outcome: Outcome): string => {
  switch (outcome._tag) {
    case "None":
      return "Nothing shared yet."
    case "Shared":
      return `Shared${outcome.target ? ` with ${outcome.target}` : ""}.`
    case "Cancelled":
      return "Closed without sharing."
    case "Failed":
      return `Couldn't share: ${outcome.reason}`
  }
}

export const ShareDemo = NitroUi.component({
  name: "ShareDemo",
  model: Schema.Struct({ outcome: Outcome }),
  message: ShareDemoMessage
}).make({
  init: () => ({ outcome: { _tag: "None" } as Outcome }),
  update: {
    ClickedShareLink: ($) =>
      $.run(share({ url: "https://ui.effect.website", subject: "Effect UI" })),
    ClickedShareText: ($) =>
      $.run(share({ text: "Effect UI, rendered with nitro-ui's native views.", subject: "Effect UI on nitro-ui" })),
    // Shows the typed failure path: the native side rejects an empty share.
    ClickedShareNothing: ($) => $.run(share({})),
    CompletedShare: ($, { completed, target }) =>
      $.evolve({ outcome: completed ? { _tag: "Shared", target } : { _tag: "Cancelled" } }),
    FailedShare: ($, { reason }) => $.evolve({ outcome: { _tag: "Failed", reason } })
  },
  view: (h, { outcome }) => {
    // One sheet at a time: while it's open, the buttons do nothing.
    const idle = !h.isRunning(Share)
    const press = <M>(message: M): M | undefined => (idle ? message : undefined)
    return h.view.layout({ flex: 1, padding: 20, gap: 12 }).style({ background: Color.system.groupedBackground }).children(
      h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
        "Opens the system share sheet: UIActivityViewController on iOS, the share chooser on Android."
      ),
      Button(h, "Share a link", press(ShareDemoMessage.ClickedShareLink())),
      Button(h, "Share text", press(ShareDemoMessage.ClickedShareText())),
      Button(h, "Share nothing (fails)", press(ShareDemoMessage.ClickedShareNothing())),
      h.text.layout({ marginTop: 8 }).typography({ fontSize: 15 }).children(idle ? describe(outcome) : "Share sheet open…")
    )
  }
})
