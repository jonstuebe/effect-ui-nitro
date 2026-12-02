// The SMS composer as Commands: each tap issues SendSMS, and how it ended
// comes back as a line the screen prints. The native side is Modules/SMS.
import { Command, UiSchema } from "@effect/ui"
import { Effect, Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import * as FileSystem from "../effect-ui-nitro/FileSystem"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import * as SMS from "../effect-ui-nitro/SMS"

const SMSDemoMessage = UiSchema.TaggedEnum({
  ClickedCheck: {},
  ClickedOne: {},
  ClickedSeveral: {},
  ClickedImage: {},
  ClickedCancel: {},
  ClickedMissingFile: {},
  ClickedTwice: {},
  WroteImage: { uri: Schema.String },
  Showed: { line: Schema.String }
})
type SMSDemoMessage = typeof SMSDemoMessage.Type

// Made-up numbers: the composer only fills them in, and nothing is sent
// until the person taps send.
const one = ["5550100"]
const several = ["5550100", "5550101", "5550102"]

const describeError = (error: SMS.SMSError): string => {
  switch (error._tag) {
    case "SMSAlreadyComposing":
      return "a composer is already open"
    case "SMSBadAttachment":
      return `${error.reason} (${error.uri})`
    default:
      return error.reason
  }
}

// Every send's outcome becomes one line, labelled with what was sent.
const send = (label: string, args: Parameters<typeof SMS.SendSMS.make>[0]) =>
  SMS.SendSMS.make(args).pipe(Command.match({
    onSuccess: ({ result }) => SMSDemoMessage.Showed({ line: `${label}: ${result}` }),
    onFailure: (error) => SMSDemoMessage.Showed({ line: `${label} failed (${error._tag}): ${describeError(error)}` })
  }))

const checkAvailable = () =>
  SMS.IsSMSAvailable.make().pipe(Command.map((available) =>
    SMSDemoMessage.Showed({ line: available ? "This device can send texts." : "This device can't send texts." })
  ))

// A small blue square, written to cache/SMS so there's a file:// image to attach.
const image =
  "iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAIAAABvFaqvAAAAH0lEQVR42mPgavlPFcQwatCoQaMGjRo0atCoQQNvEAApmX1uBygd8wAAAABJRU5ErkJggg=="

const WriteImage = Command.make("WriteSMSImage", {}, () => {
  const directory = FileSystem.Paths.join(FileSystem.Paths.cache, "SMS")
  const uri = FileSystem.Paths.join(directory, "effect-ui.png")
  return FileSystem.makeDirectory(directory, { intermediates: true }).pipe(
    Effect.andThen(FileSystem.writeText(uri, image, { encoding: "base64" })),
    Effect.as(SMSDemoMessage.WroteImage({ uri })),
    Effect.catch((error) => Effect.succeed(SMSDemoMessage.Showed({ line: `Couldn't write the image: ${error._tag}` })))
  )
})

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg | undefined) => {
  const box = h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill, opacity: onPress === undefined ? 0.5 : 1 })
  return (onPress === undefined ? box : box.on("press", onPress))
    .children(h.text.typography({ fontSize: 17, color: Color.system.blue }).children(label))
}

// The newest lines first, so both outcomes of "Compose twice" stay on screen.
const log = (lines: ReadonlyArray<string>, line: string) => [line, ...lines].slice(0, 6)

export const SMSDemo = NitroUi.component({
  name: "SMSDemo",
  model: Schema.Struct({ lines: Schema.Array(Schema.String) }),
  message: SMSDemoMessage
}).make({
  init: ($) => $.set({ lines: [] as ReadonlyArray<string> }).run(checkAvailable()),
  update: {
    ClickedCheck: ($) => $.run(checkAvailable()),
    ClickedOne: ($) => $.run(send("One recipient", { addresses: one, message: "Hello from Effect UI." })),
    ClickedSeveral: ($) =>
      $.run(send("Three recipients", { addresses: several, message: "Hello to all three of you." })),
    ClickedImage: ($) => $.run(WriteImage.make()),
    WroteImage: ($, { uri }) =>
      $.run(send("With an image", {
        addresses: one,
        message: "A blue square, attached.",
        attachments: [{ uri, mimeType: "image/png", filename: "effect-ui.png" }]
      })),
    ClickedCancel: ($) =>
      $.run(send("Cancel it", { addresses: one, message: "Tap Cancel (iOS) or back (Android) instead of sending." })),
    // The typed failures: a file that isn't there, and a second composer while one is open.
    ClickedMissingFile: ($) =>
      $.run(send("Missing file", {
        addresses: one,
        message: "This never opens.",
        attachments: [{ uri: FileSystem.Paths.join(FileSystem.Paths.cache, "SMS", "missing.png") }]
      })),
    ClickedTwice: ($) =>
      $.run(send("First composer", { addresses: one, message: "The first of two." }))
        .run(send("Second composer", { addresses: one, message: "The second of two." })),
    Showed: ($, { line }) => $.evolve({ lines: (lines) => log(lines, line) })
  },
  view: (h, { lines }) => {
    // One composer at a time, except for the button that shows what a second one does.
    const idle = !h.isRunning(SMS.SendSMS)
    const press = (message: SMSDemoMessage): SMSDemoMessage | undefined => (idle ? message : undefined)
    return h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "MFMessageComposeViewController on iOS (not on the simulator, which can't send texts), the messaging app on Android, which doesn't say whether it sent. Outcomes appear below, newest first."
        ),
        h.view.layout({ marginVertical: 6, gap: 4 }).children(
          ...(lines.length === 0 ? ["Checking…"] : lines).map((line, index) =>
            h.text.typography({ fontSize: 15, color: index === 0 ? Color.system.label : Color.system.secondaryLabel })
              .children(line)
          ),
          ...(idle ? [] : [h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children("Composer open…")])
        ),
        Button(h, "Check availability", press(SMSDemoMessage.ClickedCheck())),
        Button(h, "Text one recipient", press(SMSDemoMessage.ClickedOne())),
        Button(h, "Text three recipients", press(SMSDemoMessage.ClickedSeveral())),
        Button(h, "Text with an image", press(SMSDemoMessage.ClickedImage())),
        Button(h, "Open, then cancel", press(SMSDemoMessage.ClickedCancel())),
        Button(h, "Attach a missing file (fails)", press(SMSDemoMessage.ClickedMissingFile())),
        Button(h, "Compose twice (second fails)", press(SMSDemoMessage.ClickedTwice()))
      )
    )
  }
})
