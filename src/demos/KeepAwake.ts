// Keeping the screen awake: two tags toggled with Commands, a third held by a
// Subscription while a switch in the Model is on, and the live state read
// back from the platform. The native side is Modules/KeepAwake.
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import * as KeepAwake from "../effect-ui-nitro/KeepAwake"
import * as NitroUi from "../effect-ui-nitro/NitroUi"

const KeepAwakeDemoMessage = UiSchema.TaggedEnum({
  ClickedToggleTagA: {},
  ClickedToggleTagB: {},
  ToggledSubscription: {},
  ClickedReadState: {},
  ClickedDeactivateInactive: {},
  ClickedActivateEmpty: {},
  Showed: { result: Schema.String },
  Failed: { reason: Schema.String },
  ChangedKeepAwake: { state: KeepAwake.KeepAwakeState }
})

const tagA = "demo-a"
const tagB = "demo-b"
const subscriptionTag = "demo-subscription"

const show = <A, R>(
  command: Command.Unmatched<A, KeepAwake.KeepAwakeFailed, R, "Effect">,
  describe: (value: A) => string
) =>
  command.pipe(Command.match({
    onSuccess: (value) => KeepAwakeDemoMessage.Showed({ result: describe(value) }),
    onFailure: ({ reason }) => KeepAwakeDemoMessage.Failed({ reason })
  }))

// Activates the tag when it's off and releases it when it's on, as the state says.
const toggle = (state: KeepAwake.KeepAwakeState | null, tag: string) =>
  state?.tags.includes(tag)
    ? show(KeepAwake.Deactivate.make({ tag }), () => `Deactivated ${tag}`)
    : show(KeepAwake.Activate.make({ tag }), () => `Activated ${tag}`)

const describeState = (state: KeepAwake.KeepAwakeState) =>
  `${state.activated ? "awake" : "may sleep"}; tags: ${state.tags.length === 0 ? "(none)" : state.tags.join(", ")}`

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg) =>
  h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill })
    .on("press", onPress)
    .children(h.text.typography({ fontSize: 17, color: Color.system.blue }).children(label))

const Section = <Msg>(h: NitroUi.H<Msg>, title: string) =>
  h.text.layout({ marginTop: 8 }).typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(title)

export const KeepAwakeDemo = NitroUi.component({
  name: "KeepAwakeDemo",
  model: Schema.Struct({
    result: Schema.String,
    state: Schema.NullOr(KeepAwake.KeepAwakeState),
    subscribed: Schema.Boolean
  }),
  message: KeepAwakeDemoMessage
}).make({
  init: () => ({ result: "Nothing done yet.", state: null, subscribed: false }),
  update: {
    ClickedToggleTagA: ($) => $.run(toggle($.model.state, tagA)),
    ClickedToggleTagB: ($) => $.run(toggle($.model.state, tagB)),
    ToggledSubscription: ($) => $.evolve({ subscribed: !$.model.subscribed }),
    ClickedReadState: ($) => $.run(show(KeepAwake.GetState.make(), (state) => `Read back: ${describeState(state)}`)),
    // The typed failure: releasing a tag nobody activated.
    ClickedDeactivateInactive: ($) =>
      $.run(show(KeepAwake.Deactivate.make({ tag: "never-activated" }), () => "Deactivated a tag that wasn't active?")),
    ClickedActivateEmpty: ($) => $.run(show(KeepAwake.Activate.make({ tag: "" }), () => "Activated an empty tag?")),
    Showed: ($, { result }) => $.evolve({ result }),
    Failed: ($, { reason }) => $.evolve({ result: `Failed: ${reason}` }),
    ChangedKeepAwake: ($, { state }) => $.evolve({ state })
  },
  subscriptions: ($) => [
    KeepAwake.onChange((state) => KeepAwakeDemoMessage.ChangedKeepAwake({ state })),
    // Effect UI's `useKeepAwake`: the tag is held while this is returned.
    $.model.subscribed && KeepAwake.subscription(subscriptionTag)
  ],
  view: (h, { result, state, subscribed }) => {
    const has = (tag: string) => state?.tags.includes(tag) === true
    return h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "UIApplication.isIdleTimerDisabled on iOS, FLAG_KEEP_SCREEN_ON on Android. The screen stays awake while any tag is active."
        ),
        h.text.typography({ fontSize: 17 }).children(
          state === null ? "Screen: …" : `Screen: ${state.activated ? "kept awake" : "may sleep"}`
        ),
        h.text.typography({ fontSize: 15 }).children(
          `Active tags: ${state === null || state.tags.length === 0 ? "(none)" : state.tags.join(", ")}`
        ),
        h.text.typography({ fontSize: 15 }).children(result),
        Section(h, "COMMANDS"),
        Button(h, `${has(tagA) ? "Deactivate" : "Activate"} ${tagA}`, KeepAwakeDemoMessage.ClickedToggleTagA()),
        Button(h, `${has(tagB) ? "Deactivate" : "Activate"} ${tagB}`, KeepAwakeDemoMessage.ClickedToggleTagB()),
        Section(h, "SUBSCRIPTION"),
        Button(
          h,
          subscribed ? `Subscription on (${subscriptionTag}): turn off` : `Subscription off: turn on`,
          KeepAwakeDemoMessage.ToggledSubscription()
        ),
        Section(h, "READ BACK AND FAILURES"),
        Button(h, "Read state from the platform", KeepAwakeDemoMessage.ClickedReadState()),
        Button(h, "Deactivate an inactive tag (fails)", KeepAwakeDemoMessage.ClickedDeactivateInactive()),
        Button(h, "Activate an empty tag (fails)", KeepAwakeDemoMessage.ClickedActivateEmpty()),
        h.text.typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(
          `Leaving this screen releases ${subscriptionTag}, but not ${tagA} or ${tagB}: Command tags stay until deactivated.`
        )
      )
    )
  }
})
