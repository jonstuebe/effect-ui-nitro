// The splash screen only shows at launch, so this demo works across
// launches: it saves "hold the splash for N seconds, with or without a fade"
// to a file, and the app's root reads it at the next launch
// (`HoldLaunchSplash`, issued from Demos' `init`). The screen then shows what
// happened on this launch. The app opts in in src/index.ts, with a 10 second
// safety timeout. The native side is Modules/SplashScreen.
import { Command, Component, UiSchema } from "@effect/ui"
import { Effect, Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import * as FileSystem from "../effect-ui-nitro/FileSystem"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import * as SplashScreen from "../effect-ui-nitro/SplashScreen"

/** What the next launch does with the splash. */
const LaunchSetting = Schema.Struct({ seconds: Schema.Number, fade: Schema.Boolean })
type LaunchSetting = typeof LaunchSetting.Type

const noHold: LaunchSetting = { seconds: 0, fade: false }
const holdChoices = [0, 2, 5, 15] as const
const settingFile = () => FileSystem.Paths.join(FileSystem.Paths.document, "splash-screen-demo.json")

const readSetting: Effect.Effect<LaunchSetting> = Effect.suspend(() => FileSystem.readText(settingFile())).pipe(
  Effect.flatMap(Schema.decodeEffect(Schema.fromJsonString(LaunchSetting))),
  // No file yet, or one this version can't read: don't hold.
  Effect.orElseSucceed(() => noHold)
)

/**
 * Run at launch from the root's `init`: waits as long as the saved setting
 * says, as an app would wait for its first data, then hides the splash. A
 * hold past the safety timeout finds the splash already gone.
 */
export const HoldLaunchSplash = Command.make("HoldLaunchSplash", {}, () =>
  readSetting.pipe(
    Effect.tap(({ seconds }) => Effect.sleep(`${seconds} seconds`)),
    Effect.flatMap(({ fade }) => SplashScreen.hide({ fade })),
    Effect.tapError(Effect.logWarning),
    Effect.ignore,
    Effect.as(Component.noop)
  ))

const SplashScreenDemoMessage = UiSchema.TaggedEnum({
  CompletedGetLaunch: { report: SplashScreen.LaunchReport },
  CompletedReadSetting: { setting: LaunchSetting },
  ClickedHoldFor: { seconds: Schema.Number },
  ToggledFade: { fade: Schema.Boolean },
  SucceededSaveSetting: { setting: LaunchSetting },
  FailedSaveSetting: { reason: Schema.String },
  ClickedHideNow: {},
  ClickedHideNegativeFade: {},
  SucceededHide: { result: SplashScreen.HideResult },
  FailedHide: { reason: Schema.String }
})

const ReadSetting = Command.make("ReadSetting", {}, () =>
  readSetting.pipe(Effect.map((setting) => SplashScreenDemoMessage.CompletedReadSetting({ setting }))))

const SaveSetting = Command.make("SaveSetting", { args: { setting: LaunchSetting } }, ({ setting }) =>
  Effect.suspend(() => FileSystem.writeText(settingFile(), JSON.stringify(setting))).pipe(
    Effect.match({
      onSuccess: () => SplashScreenDemoMessage.SucceededSaveSetting({ setting }),
      onFailure: (error) => SplashScreenDemoMessage.FailedSaveSetting({ reason: String(error.message ?? error._tag) })
    })
  ))

const hideCommand = (options: { readonly fade?: boolean; readonly duration?: number }) =>
  SplashScreen.Hide.make(options).pipe(Command.match({
    onSuccess: (result) => SplashScreenDemoMessage.SucceededHide({ result }),
    onFailure: ({ reason }) => SplashScreenDemoMessage.FailedHide({ reason })
  }))

const outcomeText: { readonly [K in SplashScreen.LaunchOutcome]: string } = {
  notHeld: "not held (the app didn't opt in): it went at first render",
  holding: "still held",
  hiddenByCommand: "hidden by the Hide Command",
  hiddenByTimeout: "hidden by the safety timeout",
  failedToHold: "couldn't be held"
}

const describeLaunch = (report: SplashScreen.LaunchReport) =>
  [
    `Splash ${outcomeText[report.outcome]}.`,
    report.heldMs === null ? null : `Held for ${(report.heldMs / 1000).toFixed(1)} s.`,
    report.heldMs === null ? null : report.faded ? "Faded out." : "No fade.",
    report.timeoutMs === null ? null : `Safety timeout: ${report.timeoutMs / 1000} s.`,
    report.reason === null ? null : `Reason: ${report.reason}`
  ].filter((line) => line !== null).join(" ")

const describeSetting = ({ seconds, fade }: LaunchSetting) =>
  seconds === 0 ? `Next launch: hide at once${fade ? ", with a fade" : ""}.` : `Next launch: hold ${seconds} s, then hide ${fade ? "with a fade" : "at once"}.`

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg, selected = false) =>
  h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: selected ? Color.system.blue : Color.system.fill })
    .on("press", onPress)
    .children(h.text.typography({ fontSize: 17, color: selected ? "#FFFFFF" : Color.system.blue }).children(label))

const Section = <Msg>(h: NitroUi.H<Msg>, title: string) =>
  h.text.layout({ marginTop: 8 }).typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(title)

export const SplashScreenDemo = NitroUi.component({
  name: "SplashScreenDemo",
  model: Schema.Struct({
    launch: Schema.NullOr(SplashScreen.LaunchReport),
    setting: Schema.NullOr(LaunchSetting),
    result: Schema.String
  }),
  message: SplashScreenDemoMessage
}).make({
  init: ($) =>
    $.set({ launch: null, setting: null, result: "Nothing done yet." })
      .run(SplashScreen.GetLaunch.make().pipe(Command.map((report) => SplashScreenDemoMessage.CompletedGetLaunch({ report }))))
      .run(ReadSetting.make()),
  update: {
    CompletedGetLaunch: ($, { report }) => $.evolve({ launch: report }),
    CompletedReadSetting: ($, { setting }) => $.evolve({ setting }),
    ClickedHoldFor: ($, { seconds }) =>
      $.run(SaveSetting.make({ setting: { seconds, fade: $.model.setting?.fade ?? false } })),
    ToggledFade: ($, { fade }) =>
      $.run(SaveSetting.make({ setting: { seconds: $.model.setting?.seconds ?? 0, fade } })),
    SucceededSaveSetting: ($, { setting }) => $.evolve({ setting, result: "Saved. Quit the app and open it again." }),
    FailedSaveSetting: ($, { reason }) => $.evolve({ result: `Failed to save: ${reason}` }),
    // The splash went long ago, so this hides nothing.
    ClickedHideNow: ($) => $.run(hideCommand({ fade: true })),
    // The typed failure.
    ClickedHideNegativeFade: ($) => $.run(hideCommand({ fade: true, duration: -1 })),
    SucceededHide: ($, { result }) =>
      $.evolve({ result: `Hide: ${result.hidden ? "hid the splash" : "nothing was held"}${result.faded ? ", faded" : ""}.` }),
    FailedHide: ($, { reason }) => $.evolve({ result: `Failed: ${reason}` })
  },
  view: (h, { launch, setting, result }) =>
    h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "The splash only shows at launch. Pick how long the next launch holds it, then quit the app (swipe it away) and open it again."
        ),
        Section(h, "THIS LAUNCH"),
        h.text.typography({ fontSize: 17 }).children(launch === null ? "…" : describeLaunch(launch)),
        Section(h, "NEXT LAUNCH"),
        h.text.typography({ fontSize: 15 }).children(setting === null ? "…" : describeSetting(setting)),
        h.view.layout({ flexDirection: "row", gap: 8 }).children(
          holdChoices.map((seconds) =>
            h.view.layout({ flex: 1 }).children(
              Button(h, `${seconds} s`, SplashScreenDemoMessage.ClickedHoldFor({ seconds }), setting?.seconds === seconds)
            )
          )
        ),
        h.text.typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(
          "15 s is past the 10 s safety timeout, so the timeout hides it."
        ),
        Button(
          h,
          setting?.fade === true ? "Fade: on (turn off)" : "Fade: off (turn on)",
          SplashScreenDemoMessage.ToggledFade({ fade: setting?.fade !== true })
        ),
        Section(h, "NOW"),
        h.text.typography({ fontSize: 15 }).children(result),
        Button(h, "Hide now (nothing is held)", SplashScreenDemoMessage.ClickedHideNow()),
        Button(h, "Hide with a -1 ms fade (fails)", SplashScreenDemoMessage.ClickedHideNegativeFade())
      )
    )
})
