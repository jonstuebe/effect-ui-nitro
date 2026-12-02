// The clipboard as Commands and a Subscription: each tap issues one
// clipboard Command, and its result comes back as a message shown as text.
// The native side is Modules/Clipboard.
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Clipboard from "../effect-ui-nitro/Clipboard"
import * as Color from "../effect-ui-nitro/Color"
import * as NitroUi from "../effect-ui-nitro/NitroUi"

const ClipboardDemoMessage = UiSchema.TaggedEnum({
  ClickedCopyText: {},
  ClickedCopyUrl: {},
  ClickedCopyInvalidUrl: {},
  ClickedHasText: {},
  ClickedHasUrl: {},
  ClickedHasImage: {},
  ClickedPasteText: {},
  ClickedPasteUrl: {},
  ClickedPasteImage: {},
  Showed: { result: Schema.String },
  Failed: { reason: Schema.String },
  ChangedClipboard: { contentTypes: Schema.Array(Clipboard.ContentType) }
})

const sampleText = "Hello from Effect UI"
const sampleUrl = "https://ui.effect.website"

// Every Command maps its result to the line the demo shows, and its typed
// failure to `Failed`.
const show = <A, R>(
  command: Command.Unmatched<A, Clipboard.ClipboardFailed, R, "Effect">,
  describe: (value: A) => string
) =>
  command.pipe(Command.match({
    onSuccess: (value) => ClipboardDemoMessage.Showed({ result: describe(value) }),
    onFailure: ({ reason }) => ClipboardDemoMessage.Failed({ reason })
  }))

const yesNo = (yes: boolean) => (yes ? "yes" : "no")

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg) =>
  h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill })
    .on("press", onPress)
    .children(h.text.typography({ fontSize: 17, color: Color.system.blue }).children(label))

const Section = <Msg>(h: NitroUi.H<Msg>, title: string) =>
  h.text.layout({ marginTop: 8 }).typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(title)

export const ClipboardDemo = NitroUi.component({
  name: "ClipboardDemo",
  model: Schema.Struct({
    result: Schema.String,
    changes: Schema.Number,
    lastChange: Schema.Array(Clipboard.ContentType)
  }),
  message: ClipboardDemoMessage
}).make({
  init: () => ({ result: "Nothing done yet.", changes: 0, lastChange: [] }),
  update: {
    ClickedCopyText: ($) =>
      $.run(show(Clipboard.SetString.make({ text: sampleText }), () => `Copied text: "${sampleText}"`)),
    ClickedCopyUrl: ($) => $.run(show(Clipboard.SetUrl.make({ url: sampleUrl }), () => `Copied URL: ${sampleUrl}`)),
    // Shows the typed failure path: the native side rejects a URL without a scheme.
    ClickedCopyInvalidUrl: ($) => $.run(show(Clipboard.SetUrl.make({ url: "not a url" }), () => "Copied an invalid URL?")),
    ClickedHasText: ($) => $.run(show(Clipboard.HasString.make(), (has) => `Has text: ${yesNo(has)}`)),
    ClickedHasUrl: ($) => $.run(show(Clipboard.HasUrl.make(), (has) => `Has URL: ${yesNo(has)}`)),
    ClickedHasImage: ($) => $.run(show(Clipboard.HasImage.make(), (has) => `Has image: ${yesNo(has)}`)),
    ClickedPasteText: ($) =>
      $.run(show(Clipboard.GetString.make(), (text) => (text === "" ? "Pasted text: (none)" : `Pasted text: "${text}"`))),
    ClickedPasteUrl: ($) => $.run(show(Clipboard.GetUrl.make(), (url) => `Pasted URL: ${url ?? "(none)"}`)),
    ClickedPasteImage: ($) =>
      $.run(show(Clipboard.GetImage.make(), (image) =>
        image === undefined
          ? "Pasted image: (none)"
          : `Pasted image: ${Math.round(image.width)}×${Math.round(image.height)} PNG, ${image.data.length} characters of data`)),
    Showed: ($, { result }) => $.evolve({ result }),
    Failed: ($, { reason }) => $.evolve({ result: `Failed: ${reason}` }),
    ChangedClipboard: ($, { contentTypes }) =>
      $.evolve({ changes: $.model.changes + 1, lastChange: contentTypes })
  },
  subscriptions: () => [Clipboard.onChange((contentTypes) => ClipboardDemoMessage.ChangedClipboard({ contentTypes }))],
  view: (h, { result, changes, lastChange }) =>
    h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "UIPasteboard on iOS, ClipboardManager on Android. The checks don't read the clipboard, so they show no paste banner; the pastes do."
        ),
        h.text.typography({ fontSize: 17 }).children(result),
        h.text.typography({ fontSize: 15 }).children(
          changes === 0
            ? "Clipboard changes seen: 0"
            : `Clipboard changes seen: ${changes} (now holds: ${lastChange.length === 0 ? "nothing" : lastChange.join(", ")})`
        ),
        Section(h, "COPY"),
        Button(h, "Copy text", ClipboardDemoMessage.ClickedCopyText()),
        Button(h, "Copy a URL", ClipboardDemoMessage.ClickedCopyUrl()),
        Button(h, "Copy an invalid URL (fails)", ClipboardDemoMessage.ClickedCopyInvalidUrl()),
        Section(h, "CHECK, WITHOUT READING"),
        Button(h, "Has text?", ClipboardDemoMessage.ClickedHasText()),
        Button(h, "Has URL?", ClipboardDemoMessage.ClickedHasUrl()),
        Button(h, "Has image?", ClipboardDemoMessage.ClickedHasImage()),
        Section(h, "PASTE"),
        Button(h, "Paste text", ClipboardDemoMessage.ClickedPasteText()),
        Button(h, "Paste URL", ClipboardDemoMessage.ClickedPasteUrl()),
        Button(h, "Paste image", ClipboardDemoMessage.ClickedPasteImage())
      )
    )
})
