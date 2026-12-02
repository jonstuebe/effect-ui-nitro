// The camera as an element and a Command: the preview reports `ready` and
// typed `mountError` events, its facing, flash and zoom come from the model,
// and Take picture issues `TakePicture`, whose result comes back as a line
// of text. Camera permission goes through the Permissions Commands. The
// native side is Modules/Camera.
import { Command, UiSchema } from "@effect/ui"
import { ImageFactory, type Image as NativeImage } from "nitro-ui-renderer/hybrids"
import { Schema } from "effect"
import * as Camera from "../effect-ui-nitro/Camera"
import * as Color from "../effect-ui-nitro/Color"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import { PermissionResponse } from "../effect-ui-nitro/Permission"
import * as Permissions from "../effect-ui-nitro/Permissions"

const CameraDemoMessage = UiSchema.TaggedEnum({
  ClickedRequestPermission: {},
  ClickedShowCamera: {},
  ClickedHideCamera: {},
  ClickedFlip: {},
  ClickedFlash: {},
  ClickedZoom: {},
  ClickedTakePicture: {},
  ClickedTakePictureMissing: {},
  GotPermission: { response: PermissionResponse },
  PermissionFailed: { reason: Schema.String },
  CameraReady: {},
  CameraFailed: { code: Camera.MountErrorCode, message: Schema.String },
  TookPicture: { picture: Camera.Picture },
  PictureFailed: { reason: Schema.String }
})

const Status = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal("Hidden") }),
  Schema.Struct({ _tag: Schema.Literal("Starting") }),
  Schema.Struct({ _tag: Schema.Literal("Ready") }),
  Schema.Struct({ _tag: Schema.Literal("Failed"), code: Camera.MountErrorCode, message: Schema.String })
])
type Status = typeof Status.Type

const flashModes = Camera.FlashMode.literals
const zoomSteps = [0, 0.5, 1] as const

const takePicture = (args: Parameters<typeof Camera.TakePicture.make>[0]) =>
  Camera.TakePicture.make(args).pipe(Command.match({
    onSuccess: (picture) => CameraDemoMessage.TookPicture({ picture }),
    onFailure: ({ reason }) => CameraDemoMessage.PictureFailed({ reason })
  }))

// Without `onPress`, the button is dimmed and does nothing.
const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg | undefined) => {
  const box = h.view
    .layout({ flex: 1, paddingVertical: 10, paddingHorizontal: 12, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill, opacity: onPress === undefined ? 0.5 : 1 })
  return (onPress === undefined ? box : box.on("press", onPress))
    .children(h.text.typography({ fontSize: 16, color: Color.system.blue }).children(label))
}

const describeStatus = (status: Status): string => {
  switch (status._tag) {
    case "Hidden":
      return "Camera: hidden."
    case "Starting":
      return "Camera: starting…"
    case "Ready":
      return "Camera: ready."
    case "Failed":
      return `Camera error (${status.code}): ${status.message}`
  }
}

// The picture's thumbnail, decoded once per file: the model keeps only its URI.
const thumbnails = new Map<string, NativeImage | undefined>()
const thumbnail = (uri: string): NativeImage | undefined => {
  if (!thumbnails.has(uri)) {
    let image: NativeImage | undefined
    try {
      image = ImageFactory.loadFromFile(decodeURIComponent(uri.replace(/^file:\/\//, "")))
    } catch {
      image = undefined
    }
    thumbnails.clear()
    thumbnails.set(uri, image)
  }
  return thumbnails.get(uri)
}

export const CameraDemo = NitroUi.component({
  name: "CameraDemo",
  model: Schema.Struct({
    permission: Schema.optional(PermissionResponse),
    status: Status,
    facing: Camera.Facing,
    flash: Camera.FlashMode,
    zoom: Schema.Number,
    result: Schema.String,
    picture: Schema.optional(Camera.Picture)
  }),
  message: CameraDemoMessage
}).make({
  init: () => ({
    status: { _tag: "Hidden" } as Status,
    facing: "back" as const,
    flash: "off" as const,
    zoom: 0,
    result: "No picture yet."
  }),
  update: {
    ClickedRequestPermission: ($) =>
      $.run(Permissions.Request.make({ kind: "camera" }).pipe(Command.match({
        onSuccess: (response) => CameraDemoMessage.GotPermission({ response }),
        onFailure: ({ reason }) => CameraDemoMessage.PermissionFailed({ reason })
      }))),
    ClickedShowCamera: ($) => $.evolve({ status: { _tag: "Starting" } }),
    ClickedHideCamera: ($) => $.evolve({ status: { _tag: "Hidden" } }),
    ClickedFlip: ($) =>
      $.evolve({
        facing: $.model.facing === "back" ? "front" : "back",
        // The preview restarts on the other camera and reports ready again.
        status: $.model.status._tag === "Hidden" ? $.model.status : { _tag: "Starting" }
      }),
    ClickedFlash: ($) =>
      $.evolve({ flash: flashModes[(flashModes.indexOf($.model.flash) + 1) % flashModes.length]! }),
    ClickedZoom: ($) => {
      const next = zoomSteps[(zoomSteps.indexOf($.model.zoom as (typeof zoomSteps)[number]) + 1) % zoomSteps.length]!
      return $.evolve({ zoom: next })
    },
    ClickedTakePicture: ($) => $.run(takePicture({ quality: 0.8 })),
    // The typed failure path: no camera with this id is on screen.
    ClickedTakePictureMissing: ($) => $.run(takePicture({ camera: "missing" })),
    GotPermission: ($, { response }) => $.evolve({ permission: response }),
    PermissionFailed: ($, { reason }) => $.evolve({ result: `Permission request failed: ${reason}` }),
    CameraReady: ($) => $.evolve({ status: { _tag: "Ready" } }),
    CameraFailed: ($, { code, message }) => $.evolve({ status: { _tag: "Failed", code, message } }),
    TookPicture: ($, { picture }) =>
      $.evolve({ picture, result: `Took a ${picture.width}×${picture.height} picture: ${picture.uri}` }),
    PictureFailed: ($, { reason }) => $.evolve({ result: `Couldn't take a picture: ${reason}` })
  },
  subscriptions: () => [Permissions.onChange("camera", (response) => CameraDemoMessage.GotPermission({ response }))],
  view: (h, { permission, status, facing, flash, zoom, result, picture }) => {
    const shown = status._tag !== "Hidden"
    const idle = !h.isRunning(Camera.TakePicture)
    const image = picture === undefined ? undefined : thumbnail(picture.uri)
    return h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "A live preview: AVFoundation on iOS, CameraX on Android. The iOS simulator has no camera, so it shows an unavailable error."
        ),
        h.text.typography({ fontSize: 15 }).children(
          `Permission: ${permission === undefined ? "…" : permission.status}`
        ),
        h.view.layout({ flexDirection: "row", gap: 10 }).children(
          Button(h, "Request permission", CameraDemoMessage.ClickedRequestPermission()),
          shown
            ? Button(h, "Hide camera", CameraDemoMessage.ClickedHideCamera())
            : Button(h, "Show camera", CameraDemoMessage.ClickedShowCamera())
        ),
        h.text.typography({ fontSize: 15 }).children(describeStatus(status)),
        shown &&
          Camera.view(h)
            // A new permission state mounts a new camera, which starts with it.
            .key(`camera-${permission?.status ?? "unknown"}`)
            .layout({ height: 360 })
            .style({ cornerRadius: 12 })
            .facing(facing)
            .flash(flash)
            .zoom(zoom)
            .on("ready", CameraDemoMessage.CameraReady())
            .on("mountError", ({ code, message }) => CameraDemoMessage.CameraFailed({ code, message })),
        h.view.layout({ flexDirection: "row", gap: 10 }).children(
          Button(h, `Facing: ${facing}`, CameraDemoMessage.ClickedFlip()),
          Button(h, `Flash: ${flash}`, CameraDemoMessage.ClickedFlash()),
          Button(h, `Zoom: ${zoom}`, CameraDemoMessage.ClickedZoom())
        ),
        h.view.layout({ flexDirection: "row", gap: 10 }).children(
          Button(h, "Take picture", idle ? CameraDemoMessage.ClickedTakePicture() : undefined),
          Button(h, "Take with no camera", idle ? CameraDemoMessage.ClickedTakePictureMissing() : undefined)
        ),
        h.text.typography({ fontSize: 15 }).children(idle ? result : "Taking a picture…"),
        image !== undefined &&
          h.image
            .layout({ height: 200 })
            .style({ cornerRadius: 12 })
            .resizeMode("contain")
            .source(image)
      )
    )
  }
})
