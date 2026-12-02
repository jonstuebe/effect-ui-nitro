// App Tracking Transparency as Commands: each tap issues GetPermissions,
// RequestPermissions or GetAdvertisingId, and the outcome comes back as a
// line the screen prints. The native side is Modules/TrackingTransparency.
import { Command, UiSchema } from "@effect/ui"
import { Effect, Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import type { PermissionResponse } from "../effect-ui-nitro/Permission"
import * as Permissions from "../effect-ui-nitro/Permissions"
import * as TrackingTransparency from "../effect-ui-nitro/TrackingTransparency"

const TrackingDemoMessage = UiSchema.TaggedEnum({
  ClickedCheck: {},
  ClickedRequest: {},
  ClickedAdvertisingId: {},
  ClickedRequestTwice: {},
  ClickedOpenSettings: {},
  Showed: { line: Schema.String }
})
type TrackingDemoMessage = typeof TrackingDemoMessage.Type

/** `granted`, `denied (can't ask again: change it in Settings)`... */
const describe = ({ status, canAskAgain }: PermissionResponse) =>
  canAskAgain ? status : `${status} (can't ask again: change it in Settings)`

// Every Command's outcome becomes one line, labelled with what was done.
const show = <A, E extends { readonly _tag: string; readonly reason: string }, R>(
  label: string,
  command: Command.Unmatched<A, E, R, "Effect">,
  line: (value: A) => string
) =>
  command.pipe(Command.match({
    onSuccess: (value) => TrackingDemoMessage.Showed({ line: `${label}: ${line(value)}` }),
    onFailure: (error) => TrackingDemoMessage.Showed({ line: `${label} failed (${error._tag}): ${error.reason}` })
  }))

const request = (label: string) =>
  show(label, TrackingTransparency.RequestPermissions.make(), describe)

const CheckPlatform = Command.make("CheckPlatform", {}, () =>
  TrackingTransparency.isAvailable.pipe(
    Effect.map((prompt) =>
      TrackingDemoMessage.Showed({
        line: prompt ? "This platform has a tracking prompt." : "No tracking prompt here: Android reports the ad opt-out."
      })
    )
  ))

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg | undefined) => {
  const box = h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill, opacity: onPress === undefined ? 0.5 : 1 })
  return (onPress === undefined ? box : box.on("press", onPress))
    .children(h.text.typography({ fontSize: 17, color: Color.system.blue }).children(label))
}

// The newest lines first, so both outcomes of "Request twice" stay on screen.
const log = (lines: ReadonlyArray<string>, line: string) => [line, ...lines].slice(0, 6)

export const TrackingTransparencyDemo = NitroUi.component({
  name: "TrackingTransparencyDemo",
  model: Schema.Struct({ lines: Schema.Array(Schema.String) }),
  message: TrackingDemoMessage
}).make({
  init: ($) =>
    $.set({ lines: [] as ReadonlyArray<string> })
      .run(CheckPlatform.make())
      .run(show("Status", TrackingTransparency.GetPermissions.make(), describe)),
  update: {
    ClickedCheck: ($) => $.run(show("Status", TrackingTransparency.GetPermissions.make(), describe)),
    // The prompt shows only while the status is undetermined: allow it for
    // the granted path, "Ask App Not to Track" for the denied one.
    ClickedRequest: ($) => $.run(request("Requested")),
    ClickedAdvertisingId: ($) =>
      $.run(show("Advertising ID", TrackingTransparency.GetAdvertisingId.make(), (id) => id ?? "none (tracking not allowed)")),
    // The typed failure: the second fails at once with TrackingFailed; the first carries on.
    ClickedRequestTwice: ($) => $.run(request("First request")).run(request("Second request")),
    ClickedOpenSettings: ($) => $.run(show("Settings", Permissions.OpenSettings.make(), () => "opened")),
    Showed: ($, { line }) => $.evolve({ lines: (lines) => log(lines, line) })
  },
  view: (h, { lines }) => {
    // One request at a time, except for the button that shows what a second one does.
    const idle = !h.isRunning(TrackingTransparency.RequestPermissions)
    const press = (message: TrackingDemoMessage): TrackingDemoMessage | undefined => (idle ? message : undefined)
    return h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "ATTrackingManager and the IDFA on iOS; the Google advertising ID and its opt-out on Android, which has no prompt. Outcomes appear below, newest first."
        ),
        h.view.layout({ marginVertical: 6, gap: 4 }).children(
          ...(lines.length === 0 ? ["Checking…"] : lines).map((line, index) =>
            h.text.typography({ fontSize: 15, color: index === 0 ? Color.system.label : Color.system.secondaryLabel })
              .children(line)
          ),
          ...(idle ? [] : [h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children("Request open…")])
        ),
        Button(h, "Check status", press(TrackingDemoMessage.ClickedCheck())),
        Button(h, "Ask to track", press(TrackingDemoMessage.ClickedRequest())),
        Button(h, "Get advertising ID", press(TrackingDemoMessage.ClickedAdvertisingId())),
        Button(h, "Request twice (second fails)", press(TrackingDemoMessage.ClickedRequestTwice())),
        Button(h, "Open app Settings", press(TrackingDemoMessage.ClickedOpenSettings()))
      )
    )
  }
})
