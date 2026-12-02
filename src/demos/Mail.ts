// The mail composer as Commands: each tap issues ComposeMail (or checks
// availability), and the outcome comes back as a message the screen prints.
// The native side is Modules/MailComposer.
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import { Paths, WriteFile } from "../effect-ui-nitro/FileSystem"
import { ComposeMail, IsMailAvailable, type MailComposerError } from "../effect-ui-nitro/MailComposer"
import * as NitroUi from "../effect-ui-nitro/NitroUi"

const MailDemoMessage = UiSchema.TaggedEnum({
  ClickedCheck: {},
  ClickedPlain: {},
  ClickedHtml: {},
  ClickedAttachment: {},
  ClickedMissingAttachment: {},
  ClickedTwoComposers: {},
  Checked: { available: Schema.Boolean },
  WroteAttachment: { uri: Schema.String },
  Composed: { label: Schema.String, status: Schema.String },
  Failed: { label: Schema.String, error: Schema.String }
})
type MailDemoMessage = typeof MailDemoMessage.Type

const describeError = (error: MailComposerError): string => `${error._tag}: ${error.message}`

// Every composer maps its outcome the same way, labelled with the button that opened it.
const compose = (label: string, options: Parameters<typeof ComposeMail.make>[0]) =>
  ComposeMail.make(options).pipe(Command.match({
    onSuccess: ({ status }) => MailDemoMessage.Composed({ label, status }),
    onFailure: (error) => MailDemoMessage.Failed({ label, error: describeError(error) })
  }))

const plain = {
  recipients: ["someone@example.com"],
  ccRecipients: ["cc@example.com"],
  subject: "Hello from Effect UI",
  body: "Sent from the Mail demo, on nitro-ui's native views."
}

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg | undefined) => {
  const box = h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill, opacity: onPress === undefined ? 0.5 : 1 })
  return (onPress === undefined ? box : box.on("press", onPress))
    .children(h.text.typography({ fontSize: 17, color: Color.system.blue }).children(label))
}

// The newest lines first, so two composers' outcomes both stay on screen.
const log = (lines: ReadonlyArray<string>, line: string) => [line, ...lines].slice(0, 6)

export const MailDemo = NitroUi.component({
  name: "MailDemo",
  model: Schema.Struct({ lines: Schema.Array(Schema.String) }),
  message: MailDemoMessage
}).make({
  init: () => ({ lines: [] as ReadonlyArray<string> }),
  update: {
    ClickedCheck: ($) =>
      $.run(IsMailAvailable.make().pipe(Command.map((available) => MailDemoMessage.Checked({ available })))),
    // Tap Cancel in the composer for the cancel path: `cancelled` on iOS.
    ClickedPlain: ($) => $.run(compose("Plain", plain)),
    ClickedHtml: ($) =>
      $.run(compose("HTML", {
        recipients: ["someone@example.com"],
        subject: "HTML from Effect UI",
        body: "<h2>Hello</h2><p>This body is <b>HTML</b>, with a <a href=\"https://ui.effect.website\">link</a>.</p>",
        isHtml: true
      })),
    // Writes a small file with the FileSystem module, then attaches it.
    ClickedAttachment: ($) =>
      $.run(WriteFile.make({
        uri: Paths.join(Paths.cache, "mail-demo.txt"),
        contents: `Attached by the Mail demo at ${new Date().toISOString()}.\n`
      }).pipe(Command.match({
        onSuccess: (uri) => MailDemoMessage.WroteAttachment({ uri }),
        onFailure: (error) => MailDemoMessage.Failed({ label: "Attachment", error: `${error._tag}: ${error.message}` })
      }))),
    WroteAttachment: ($, { uri }) =>
      $.run(compose("Attachment", { ...plain, subject: "A file from Effect UI", attachments: [uri] })),
    // The typed failure: nothing is at this path, so it fails before anything opens.
    ClickedMissingAttachment: ($) =>
      $.run(compose("Missing file", { ...plain, attachments: [Paths.join(Paths.cache, "no-such-file.txt")] })),
    // The second fails at once with AlreadyComposing while the first is open.
    ClickedTwoComposers: ($) => $.run(compose("First of two", plain)).run(compose("Second of two", plain)),
    Checked: ($, { available }) =>
      $.evolve({ lines: (lines) => log(lines, `Available: ${available ? "yes" : "no"}.`) }),
    Composed: ($, { label, status }) => $.evolve({ lines: (lines) => log(lines, `${label}: ${status}.`) }),
    Failed: ($, { label, error }) => $.evolve({ lines: (lines) => log(lines, `${label}: ${error}`) })
  },
  view: (h, { lines }) => {
    // One composer at a time, except for the button that shows what a second one does.
    const idle = !h.isRunning(ComposeMail)
    const press = (message: MailDemoMessage): MailDemoMessage | undefined => (idle ? message : undefined)
    return h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "The Mail composer on iOS, or a mailto: link without a Mail account; a mail app on Android. Only iOS's composer reports sent, saved or cancelled. Outcomes appear below, newest first."
        ),
        h.view.layout({ marginVertical: 6, gap: 4 }).children(
          ...(lines.length === 0 ? ["Nothing composed yet."] : lines).map((line, index) =>
            h.text.typography({ fontSize: 15, color: index === 0 ? Color.system.label : Color.system.secondaryLabel })
              .children(line)
          ),
          ...(idle ? [] : [h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children("Composer open…")])
        ),
        Button(h, "Check availability", press(MailDemoMessage.ClickedCheck())),
        Button(h, "Compose plain mail", press(MailDemoMessage.ClickedPlain())),
        Button(h, "Compose HTML mail", press(MailDemoMessage.ClickedHtml())),
        Button(h, "Compose with an attachment", press(MailDemoMessage.ClickedAttachment())),
        Button(h, "Attach a missing file (fails)", press(MailDemoMessage.ClickedMissingAttachment())),
        Button(h, "Open two composers (second fails)", press(MailDemoMessage.ClickedTwoComposers()))
      )
    )
  }
})
