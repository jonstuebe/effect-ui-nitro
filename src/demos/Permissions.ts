// Runtime permissions as Commands and a Subscription: each kind shows its
// live state (the Subscription re-reports it when the app returns from
// Settings), and its buttons issue the Get and Request Commands, whose results
// come back as a line of text. The native side is Modules/Permissions.
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import { PermissionResponse } from "../effect-ui-nitro/Permission"
import * as Permissions from "../effect-ui-nitro/Permissions"

const PermissionsDemoMessage = UiSchema.TaggedEnum({
  ClickedCheck: { kind: Permissions.PermissionKind },
  ClickedRequest: { kind: Permissions.PermissionKind },
  ClickedOpenSettings: {},
  Showed: { result: Schema.String },
  Failed: { reason: Schema.String },
  Changed: { kind: Permissions.PermissionKind, response: PermissionResponse }
})

const kinds = Permissions.PermissionKind.literals

/** `granted`, `denied (ask in Settings)`... */
const describe = ({ status, canAskAgain }: PermissionResponse) =>
  canAskAgain ? status : `${status} (can't ask again: use Settings)`

const show = <A, R>(
  command: Command.Unmatched<A, Permissions.PermissionFailed, R, "Effect">,
  line: (value: A) => string
) =>
  command.pipe(Command.match({
    onSuccess: (value) => PermissionsDemoMessage.Showed({ result: line(value) }),
    onFailure: ({ reason }) => PermissionsDemoMessage.Failed({ reason })
  }))

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg) =>
  h.view
    .layout({ flex: 1, paddingVertical: 10, paddingHorizontal: 12, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill })
    .on("press", onPress)
    .children(h.text.typography({ fontSize: 16, color: Color.system.blue }).children(label))

const Section = <Msg>(h: NitroUi.H<Msg>, title: string) =>
  h.text.layout({ marginTop: 8 }).typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(title)

export const PermissionsDemo = NitroUi.component({
  name: "PermissionsDemo",
  model: Schema.Struct({
    result: Schema.String,
    live: Schema.Record(Schema.String, PermissionResponse),
    reports: Schema.Number
  }),
  message: PermissionsDemoMessage
}).make({
  init: () => ({ result: "Nothing done yet.", live: {}, reports: 0 }),
  update: {
    ClickedCheck: ($, { kind }) =>
      $.run(show(Permissions.Get.make({ kind }), (response) => `Checked ${kind}: ${describe(response)}`)),
    // Also the typed failure path: `location-background` before
    // `location-foreground` is granted fails with PermissionFailed.
    ClickedRequest: ($, { kind }) =>
      $.run(show(Permissions.Request.make({ kind }), (response) => `Requested ${kind}: ${describe(response)}`)),
    ClickedOpenSettings: ($) => $.run(show(Permissions.OpenSettings.make(), () => "Opened Settings")),
    Showed: ($, { result }) => $.evolve({ result }),
    Failed: ($, { reason }) => $.evolve({ result: `Failed: ${reason}` }),
    Changed: ($, { kind, response }) =>
      $.evolve({ live: { ...$.model.live, [kind]: response }, reports: $.model.reports + 1 })
  },
  subscriptions: () =>
    kinds.map((kind) => Permissions.onChange(kind, (response) => PermissionsDemoMessage.Changed({ kind, response }))),
  view: (h, { result, live, reports }) =>
    h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "Each kind's state updates live, and again when you come back from Settings. Request shows the system prompt only while the state is undetermined (or denied, once, on Android)."
        ),
        h.text.typography({ fontSize: 17 }).children(result),
        h.text.typography({ fontSize: 15 }).children(`Live reports: ${reports}`),
        ...kinds.flatMap((kind) => [
          Section(h, kind.toUpperCase()),
          h.text.typography({ fontSize: 15 }).children(`Now: ${live[kind] ? describe(live[kind]) : "…"}`),
          h.view.layout({ flexDirection: "row", gap: 10 }).children(
            Button(h, "Check", PermissionsDemoMessage.ClickedCheck({ kind })),
            Button(h, "Request", PermissionsDemoMessage.ClickedRequest({ kind }))
          )
        ]),
        Section(h, "FAILURE"),
        h.text.typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(
          "Fails while location-foreground isn't granted yet."
        ),
        h.view.layout({ flexDirection: "row" }).children(
          Button(h, "Background location first", PermissionsDemoMessage.ClickedRequest({ kind: "location-background" }))
        ),
        Section(h, "SETTINGS"),
        h.view.layout({ flexDirection: "row" }).children(
          Button(h, "Open app Settings", PermissionsDemoMessage.ClickedOpenSettings())
        )
      )
    )
})
