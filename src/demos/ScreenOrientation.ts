// The screen orientation: the live orientation and lock from a Subscription,
// the window size from the existing Environment Subscription (so a rotation
// shows both update), Lock and Unlock Commands, and the typed failures. The
// native side is Modules/ScreenOrientation.
import { Command, UiSchema } from "@effect/ui"
import { Effect, Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import * as NitroEnvironment from "../effect-ui-nitro/NitroEnvironment"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import * as ScreenOrientation from "../effect-ui-nitro/ScreenOrientation"

const ScreenOrientationDemoMessage = UiSchema.TaggedEnum({
  ClickedLock: { lock: ScreenOrientation.OrientationLock },
  ClickedUnlock: {},
  ClickedReadState: {},
  ClickedCheckSupport: {},
  Showed: { result: Schema.String },
  Failed: { reason: Schema.String },
  ChangedOrientation: { state: ScreenOrientation.OrientationState },
  ChangedWindowSize: { size: NitroEnvironment.SizeSchema }
})

const describeFailure = (error: ScreenOrientation.LockError) => {
  switch (error._tag) {
    case "InvalidLock":
      return `InvalidLock: "${error.lock}" isn't a lock to apply.`
    case "UnsupportedLock":
      return `UnsupportedLock (${error.lock}): ${error.reason}`
    case "ScreenOrientationFailed":
      return `ScreenOrientationFailed: ${error.reason}`
  }
}

const show = <A, R>(
  command: Command.Unmatched<A, ScreenOrientation.LockError, R, "Effect">,
  describe: (value: A) => string
) =>
  command.pipe(Command.match({
    onSuccess: (value) => ScreenOrientationDemoMessage.Showed({ result: describe(value) }),
    onFailure: (error) => ScreenOrientationDemoMessage.Failed({ reason: describeFailure(error) })
  }))

const applicableLocks = ScreenOrientation.OrientationLock.literals.filter((lock) => lock !== "other" && lock !== "unknown")

// Every lock at once, as Expo's supportsOrientationLockAsync per lock.
const CheckSupport = Command.make("CheckSupport", {}, () =>
  Effect.forEach(applicableLocks, (lock) =>
    ScreenOrientation.supportsLock(lock).pipe(Effect.map((supported) => [lock, supported] as const))).pipe(
      Effect.match({
        onSuccess: (results) => {
          const yes = results.filter(([, supported]) => supported).map(([lock]) => lock)
          const no = results.filter(([, supported]) => !supported).map(([lock]) => lock)
          return ScreenOrientationDemoMessage.Showed({
            result: `Supported: ${yes.join(", ") || "(none)"}. Not supported: ${no.join(", ") || "(none)"}.`
          })
        },
        onFailure: ({ reason }) => ScreenOrientationDemoMessage.Failed({ reason })
      })
    ))

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg) =>
  h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill })
    .on("press", onPress)
    .children(h.text.typography({ fontSize: 17, color: Color.system.blue }).children(label))

const Section = <Msg>(h: NitroUi.H<Msg>, title: string) =>
  h.text.layout({ marginTop: 8 }).typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(title)

const lockButtons: ReadonlyArray<readonly [ScreenOrientation.OrientationLock, string]> = [
  ["portraitUp", "Lock portrait up"],
  ["portrait", "Lock portrait (either way up)"],
  ["landscape", "Lock landscape (either side)"],
  ["landscapeLeft", "Lock landscape left"],
  ["landscapeRight", "Lock landscape right"],
  ["all", "Lock all"]
]

export const ScreenOrientationDemo = NitroUi.component({
  name: "ScreenOrientationDemo",
  model: Schema.Struct({
    result: Schema.String,
    state: Schema.NullOr(ScreenOrientation.OrientationState),
    size: Schema.NullOr(NitroEnvironment.SizeSchema)
  }),
  message: ScreenOrientationDemoMessage
}).make({
  init: () => ({ result: "Nothing done yet.", state: null, size: null }),
  update: {
    ClickedLock: ($, { lock }) => $.run(show(ScreenOrientation.Lock.make({ lock }), () => `Locked to ${lock}`)),
    ClickedUnlock: ($) => $.run(show(ScreenOrientation.Unlock.make(), () => "Unlocked (default)")),
    ClickedReadState: ($) =>
      $.run(show(
        ScreenOrientation.GetState.make(),
        ({ orientation, lock }) => `Read back: ${orientation}, lock ${lock}`
      )),
    ClickedCheckSupport: ($) => $.run(CheckSupport.make()),
    Showed: ($, { result }) => $.evolve({ result }),
    Failed: ($, { reason }) => $.evolve({ result: `Failed: ${reason}` }),
    ChangedOrientation: ($, { state }) => $.evolve({ state }),
    ChangedWindowSize: ($, { size }) => $.evolve({ size })
  },
  subscriptions: () => [
    ScreenOrientation.onChange((state) => ScreenOrientationDemoMessage.ChangedOrientation({ state })),
    NitroEnvironment.onWindowSize((size) => ScreenOrientationDemoMessage.ChangedWindowSize({ size }))
  ],
  view: (h, { result, state, size }) =>
    h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "UIWindowScene geometry and the app's delegates on iOS, Activity.requestedOrientation on Android."
        ),
        h.text.typography({ fontSize: 17 }).children(`Orientation: ${state?.orientation ?? "…"}`),
        h.text.typography({ fontSize: 17 }).children(`Lock: ${state?.lock ?? "…"}`),
        h.text.typography({ fontSize: 15 }).children(
          `Window: ${size === null ? "…" : `${Math.round(size.width)} × ${Math.round(size.height)}`}`
        ),
        h.text.typography({ fontSize: 15 }).children(result),
        Section(h, "LOCK"),
        ...lockButtons.map(([lock, label]) => Button(h, label, ScreenOrientationDemoMessage.ClickedLock({ lock }))),
        Button(h, "Unlock", ScreenOrientationDemoMessage.ClickedUnlock()),
        Section(h, "READ BACK AND FAILURES"),
        Button(h, "Read state", ScreenOrientationDemoMessage.ClickedReadState()),
        Button(h, "Which locks are supported?", ScreenOrientationDemoMessage.ClickedCheckSupport()),
        Button(
          h,
          "Lock portrait down (fails on iPhone)",
          ScreenOrientationDemoMessage.ClickedLock({ lock: "portraitDown" })
        ),
        Button(h, "Lock \"other\" (fails)", ScreenOrientationDemoMessage.ClickedLock({ lock: "other" })),
        h.text.typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(
          "The lock outlives this screen: unlock before leaving."
        )
      )
    )
})
