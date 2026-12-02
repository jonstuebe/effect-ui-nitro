// The counter from the Effect UI launch article, rendered with nitro-ui's
// native views instead of HTML.
import { Command, Subscription, UiSchema } from "@effect/ui"
import { Effect, Schema, Stream } from "effect"
import * as NitroUi from "./effect-ui-nitro/NitroUi"
import * as Color from "./effect-ui-nitro/Color"

export const CounterMessage = UiSchema.TaggedEnum({
  ClickedAdd: { amount: Schema.Number },
  ClickedResetAfterDelay: {},
  CompletedDelayReset: {},
  ClickedToggleAutoCount: {},
  Ticked: {}
})

export const DelayReset = Command.make(
  "DelayReset",
  {},
  () => Effect.sleep("1 second").pipe(Effect.as(CounterMessage.CompletedDelayReset()))
)

// A view function, not a Component: a tappable rounded box with a label.
const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg) =>
  h.view
    .layout({ marginTop: 12, paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill })
    .on("press", onPress)
    .children(h.text.typography({ fontSize: 17, color: Color.system.blue }).children(label))

export const Counter = NitroUi.component({
  name: "Counter",
  model: Schema.Struct({
    count: Schema.Number,
    isAutoCounting: Schema.Boolean
  }),
  message: CounterMessage
}).make({
  init: () => ({ count: 0, isAutoCounting: false }),
  update: {
    ClickedAdd: ($, { amount }) => $.evolve({ count: (count) => count + amount }),
    ClickedResetAfterDelay: ($) => $.run(DelayReset.make()),
    CompletedDelayReset: ($) => $.evolve({ count: 0 }),
    ClickedToggleAutoCount: ($) => $.evolve({ isAutoCounting: (on) => !on }),
    Ticked: ($) => $.evolve({ count: (count) => count + 1 })
  },
  subscriptions: ({ model }) => [
    model.isAutoCounting &&
    Subscription.make(
      "tick",
      Stream.tick("1 second").pipe(
        Stream.drop(1),
        Stream.map(() => CounterMessage.Ticked())
      )
    )
  ],
  view: (h, model) =>
    h.view.layout({ flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 24 }).children(
      h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children("Effect UI on nitro-ui"),
      h.text.typography({ fontSize: 64, fontWeight: "bold" }).children(String(model.count)),
      h.view.layout({ flexDirection: "row", gap: 12 }).children(
        Button(h, "−1", CounterMessage.ClickedAdd({ amount: -1 })),
        Button(h, "+1", CounterMessage.ClickedAdd({ amount: 1 }))
      ),
      Button(
        h,
        h.isRunning(DelayReset) ? "Resetting…" : "Reset in 1 second",
        CounterMessage.ClickedResetAfterDelay()
      ),
      Button(
        h,
        model.isAutoCounting ? "Stop" : "Auto-count",
        CounterMessage.ClickedToggleAutoCount()
      )
    )
})
