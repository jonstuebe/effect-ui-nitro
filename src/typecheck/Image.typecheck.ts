// Type-level tests for `h.image`. `bunx tsc --noEmit` must accept this file:
// every `@ts-expect-error` line has to be an error.
import { UiSchema } from "@effect/ui"
import { Schema } from "effect"
import type { ImageErrorPayload, ImageLoadPayload } from "../effect-ui-nitro/elements/Image"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import ring from "../demos/assets/ring.png"

const Msg = UiSchema.TaggedEnum({
  Loaded: { url: Schema.String },
  Failed: { message: Schema.String, status: Schema.Number },
  Pressed: {}
})

export const ImageTypecheck = NitroUi.component({
  name: "ImageTypecheck",
  model: Schema.Struct({}),
  message: Msg
}).make({
  init: () => ({}),
  update: { Loaded: ($) => $, Failed: ($) => $, Pressed: ($) => $ },
  view: (h) =>
    h.view.children(
      // OK: remote, sized remote, symbol, bundled asset, every typed prop and event.
      h.image
        .source({ uri: "https://example.com/a.jpg", headers: { Authorization: "x" } })
        .resizeMode("contain")
        .decodeSize("original")
        .recyclingKey("a")
        .layout({ width: 40, height: 40, overflow: "hidden" })
        .style({ cornerRadius: 8, tintColor: "#ff0000", filter: [{ dropShadow: { offsetX: 0, offsetY: 2, color: "black" } }] })
        .on("load", (p: ImageLoadPayload) => Msg.Loaded({ url: p.url ?? p.uri }))
        .on("error", (p: ImageErrorPayload) => Msg.Failed({ message: p.message, status: p.status ?? 0 }))
        .on("press", Msg.Pressed()),
      h.image.source({ uri: "u", sized: ({ width, height }) => `u/${width}x${height}` }),
      h.image.source({ symbol: "star" }),
      h.image.source(ring),

      // @ts-expect-error a bare string is not a source; use { uri }
      h.image.source("https://example.com/a.jpg"),
      // @ts-expect-error `url` is not a source field
      h.image.source({ url: "https://example.com/a.jpg" }),
      // @ts-expect-error `sized` must return a URL string
      h.image.source({ uri: "u", sized: () => 42 }),
      // @ts-expect-error not one of nitro-ui's ResizeModes
      h.image.resizeMode("fill"),
      // @ts-expect-error not an ImageDecodeSize
      h.image.decodeSize("thumbnail"),
      // @ts-expect-error tintColor must be a ColorValue
      h.image.style({ tintColor: true }),
      // @ts-expect-error a View-only layout prop typo
      h.image.layout({ widht: 10 }),
      // @ts-expect-error images have no `change` event
      h.image.on("change", Msg.Pressed()),
      // @ts-expect-error the load payload has no `message`
      h.image.on("load", (p) => Msg.Failed({ message: p.message, status: 0 })),
      // @ts-expect-error the error payload's status may be undefined
      h.image.on("error", (p) => Msg.Failed({ message: p.message, status: p.status })),
      // @ts-expect-error images are void elements: no children
      h.image.children(h.text.children("caption")),
      // @ts-expect-error `typography` is a text prop, not an image prop
      h.image.typography({ fontSize: 12 })
    )
})
