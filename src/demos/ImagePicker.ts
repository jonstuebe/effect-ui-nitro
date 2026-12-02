// The system pickers as Commands: each button issues LaunchImageLibrary or
// LaunchCamera, and the result comes back as a message. Picked images show
// with `h.image`, which reads their `file://` URIs; every asset's metadata
// shows as text. The native side is Modules/ImagePicker.
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import * as ImagePicker from "../effect-ui-nitro/ImagePicker"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import { PermissionResponse } from "../effect-ui-nitro/Permission"
import * as Permissions from "../effect-ui-nitro/Permissions"

const ImagePickerDemoMessage = UiSchema.TaggedEnum({
  ClickedPickPhoto: {},
  ClickedPickSeveral: {},
  ClickedPickVideo: {},
  ClickedPickCompressed: {},
  ClickedTakePhoto: {},
  ClickedBadQuality: {},
  ClickedOpenSettings: {},
  OpenedSettings: {},
  Picked: { result: ImagePicker.ImagePickerResult },
  Failed: { reason: Schema.String },
  DeniedCamera: { permission: PermissionResponse },
  LoadedImage: { uri: Schema.String },
  FailedImage: { uri: Schema.String, message: Schema.String }
})

const Outcome = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal("None") }),
  Schema.Struct({ _tag: Schema.Literal("Picked"), assets: Schema.Array(ImagePicker.ImagePickerAsset) }),
  Schema.Struct({ _tag: Schema.Literal("Canceled") }),
  Schema.Struct({ _tag: Schema.Literal("Failed"), reason: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal("Denied"), permission: PermissionResponse })
])
type Outcome = typeof Outcome.Type

// Every picker maps its result into this component's messages the same way.
const picked = {
  onSuccess: (result: ImagePicker.ImagePickerResult) => ImagePickerDemoMessage.Picked({ result }),
  onFailure: (error: ImagePicker.ImagePickerFailed | ImagePicker.CameraPermissionDenied) =>
    error._tag === "CameraPermissionDenied"
      ? ImagePickerDemoMessage.DeniedCamera({ permission: error.permission })
      : ImagePickerDemoMessage.Failed({ reason: error.reason })
}
const pick = (args: Parameters<typeof ImagePicker.LaunchImageLibrary.make>[0]) =>
  ImagePicker.LaunchImageLibrary.make(args).pipe(Command.match(picked))

// Without `onPress`, the button is dimmed and does nothing.
const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg | undefined) => {
  const box = h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 16, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill, opacity: onPress === undefined ? 0.5 : 1 })
  return (onPress === undefined ? box : box.on("press", onPress))
    .children(h.text.typography({ fontSize: 16, color: Color.system.blue }).children(label))
}

const describe = (outcome: Outcome): string => {
  switch (outcome._tag) {
    case "None":
      return "Nothing picked yet."
    case "Picked":
      return `Picked ${outcome.assets.length} ${outcome.assets.length === 1 ? "asset" : "assets"}.`
    case "Canceled":
      return "Canceled: nothing picked."
    case "Failed":
      return `Failed: ${outcome.reason}`
    case "Denied":
      return `Camera permission ${outcome.permission.status}${
        outcome.permission.canAskAgain ? "." : " (can't ask again: use Settings)."
      }`
  }
}

const megabytes = (bytes: number) => `${(bytes / 1_000_000).toFixed(2)} MB`

/** `image · 4032×3024 · IMG_0001.HEIC · 2.10 MB · image/heic`. */
const metadata = (asset: ImagePicker.ImagePickerAsset): string =>
  [
    asset.type,
    `${Math.round(asset.width)}×${Math.round(asset.height)}`,
    asset.fileName ?? "(no file name)",
    asset.fileSize !== undefined ? megabytes(asset.fileSize) : undefined,
    asset.mimeType,
    asset.duration !== undefined ? `${(asset.duration / 1000).toFixed(1)} s` : undefined
  ].filter((part) => part !== undefined).join(" · ")

export const ImagePickerDemo = NitroUi.component({
  name: "ImagePickerDemo",
  model: Schema.Struct({
    outcome: Outcome,
    // What `h.image` reported for each picked image's URI.
    loads: Schema.Record(Schema.String, Schema.String)
  }),
  message: ImagePickerDemoMessage
}).make({
  init: () => ({ outcome: { _tag: "None" } as Outcome, loads: {} }),
  update: {
    ClickedPickPhoto: ($) => $.run(pick({ mediaTypes: "images" })),
    ClickedPickSeveral: ($) => $.run(pick({ mediaTypes: "all", allowsMultipleSelection: true, selectionLimit: 3 })),
    ClickedPickVideo: ($) => $.run(pick({ mediaTypes: "videos" })),
    ClickedPickCompressed: ($) => $.run(pick({ mediaTypes: "images", quality: 0.5 })),
    ClickedTakePhoto: ($) => $.run(ImagePicker.LaunchCamera.make({ quality: 0.8 }).pipe(Command.match(picked))),
    // The typed failure path: quality must be from 0 to 1.
    ClickedBadQuality: ($) => $.run(pick({ quality: 2 })),
    ClickedOpenSettings: ($) =>
      $.run(Permissions.OpenSettings.make().pipe(Command.match({
        onSuccess: () => ImagePickerDemoMessage.OpenedSettings(),
        onFailure: ({ reason }) => ImagePickerDemoMessage.Failed({ reason })
      }))),
    OpenedSettings: ($) => $.model,
    Picked: ($, { result }) =>
      $.evolve({
        outcome: result.canceled ? { _tag: "Canceled" } : { _tag: "Picked", assets: result.assets },
        loads: {}
      }),
    Failed: ($, { reason }) => $.evolve({ outcome: { _tag: "Failed", reason } }),
    DeniedCamera: ($, { permission }) => $.evolve({ outcome: { _tag: "Denied", permission } }),
    LoadedImage: ($, { uri }) => $.evolve({ loads: { ...$.model.loads, [uri]: "Shown with h.image." } }),
    FailedImage: ($, { uri, message }) =>
      $.evolve({ loads: { ...$.model.loads, [uri]: `h.image couldn't show it: ${message}` } })
  },
  view: (h, { outcome, loads }) => {
    // One picker at a time: while one is open, the buttons do nothing.
    const idle = !h.isRunning(ImagePicker.LaunchImageLibrary) && !h.isRunning(ImagePicker.LaunchCamera)
    const press = <M>(message: M): M | undefined => (idle ? message : undefined)
    const assets = outcome._tag === "Picked" ? outcome.assets : []
    return h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "The library picker (PHPicker on iOS, the photo picker on Android) needs no permission. The camera asks for it first."
        ),
        Button(h, "Pick a photo", press(ImagePickerDemoMessage.ClickedPickPhoto())),
        Button(h, "Pick up to 3 photos or videos", press(ImagePickerDemoMessage.ClickedPickSeveral())),
        Button(h, "Pick a video", press(ImagePickerDemoMessage.ClickedPickVideo())),
        Button(h, "Pick a photo at quality 0.5", press(ImagePickerDemoMessage.ClickedPickCompressed())),
        Button(h, "Take a photo", press(ImagePickerDemoMessage.ClickedTakePhoto())),
        Button(h, "Pick at quality 2 (fails)", press(ImagePickerDemoMessage.ClickedBadQuality())),
        h.text.layout({ marginTop: 8 }).typography({ fontSize: 17 }).children(idle ? describe(outcome) : "Picker open…"),
        ...(outcome._tag === "Denied" && !outcome.permission.canAskAgain
          ? [Button(h, "Open app Settings", ImagePickerDemoMessage.ClickedOpenSettings())]
          : []),
        ...assets.map((asset, index) =>
          h.view.key(asset.uri).layout({ gap: 6, marginTop: 8 }).children(
            h.text.typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(`#${index + 1}`),
            ...(asset.type === "image"
              ? [
                h.image
                  .source({ uri: asset.uri })
                  .resizeMode("contain")
                  .layout({ height: 220, overflow: "hidden" })
                  .style({ cornerRadius: 12, background: Color.system.fill })
                  .on("load", ({ uri }) => ImagePickerDemoMessage.LoadedImage({ uri }))
                  .on("error", ({ uri, message }) => ImagePickerDemoMessage.FailedImage({ uri, message })),
                h.text.typography({ fontSize: 13 }).children(loads[asset.uri] ?? "Loading…")
              ]
              : [h.text.typography({ fontSize: 13, color: Color.system.secondaryLabel }).children("Videos show as metadata only.")]),
            h.text.typography({ fontSize: 15 }).children(metadata(asset)),
            h.text.typography({ fontSize: 12, color: Color.system.secondaryLabel }).children(asset.uri)
          )
        )
      )
    )
  }
})
