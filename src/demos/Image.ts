// `h.image` demo: remote photos requested at display size, a broken URL whose
// `error` event shows up as a message, an SF Symbol and a bundled PNG.
import { UiSchema } from "@effect/ui"
import { Schema } from "effect"
import type { ImageSource, PixelSize } from "../effect-ui-nitro/elements/Image"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import ring from "./assets/ring.png"
import * as Color from "../effect-ui-nitro/Color"

export const ImageMessage = UiSchema.TaggedEnum({
  Loaded: { label: Schema.String, byteLength: Schema.Number, url: Schema.String },
  Failed: { label: Schema.String, message: Schema.String }
})

// picsum.photos serves any size, so ask for exactly the pixels we draw.
const photo = (id: number): ImageSource => ({
  uri: `https://picsum.photos/id/${id}`,
  sized: ({ width, height }: PixelSize) => `https://picsum.photos/id/${id}/${width}/${height}`
})

const tiles: ReadonlyArray<{
  readonly label: string
  readonly source: ImageSource
  readonly fit?: "cover" | "contain"
  readonly tint?: Color.Color
}> = [
  { label: "Photo 10", source: photo(10) },
  { label: "Photo 29", source: photo(29) },
  { label: "Photo 64", source: photo(64) },
  { label: "Broken URL", source: { uri: "https://picsum.photos/this/does/not/exist.jpg" } },
  { label: "SF Symbol", source: { symbol: "photo.on.rectangle.angled" }, fit: "contain", tint: Color.system.blue },
  { label: "Bundled PNG", source: ring, fit: "contain" }
]

export const ImageDemo = NitroUi.component({
  name: "ImageDemo",
  model: Schema.Struct({ status: Schema.Record(Schema.String, Schema.String) }),
  message: ImageMessage
}).make({
  init: () => ({ status: {} }),
  update: {
    Loaded: ($, { label, byteLength, url }) =>
      $.evolve({
        status: (s) => ({
          ...s,
          [label]: url === "" ? "loaded" : `loaded ${Math.round(byteLength / 1024)} KB · ${url.split("/").slice(-2).join("×")} px`
        })
      }),
    Failed: ($, { label, message }) => $.evolve({ status: (s) => ({ ...s, [label]: `error: ${message}` }) })
  },
  view: (h, model) =>
    h.view.layout({ flex: 1, paddingTop: 80, paddingHorizontal: 16 }).children(
      h.text.typography({ fontSize: 28, fontWeight: "bold" }).children("h.image"),
      h.view.layout({ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", marginTop: 12 }).children(
        tiles.map(({ label, source, fit = "cover", tint }) =>
          h.view.key(label).layout({ width: "48%", marginBottom: 16 }).children(
            h.image
              .source(source)
              .resizeMode(fit)
              // `overflow: "hidden"` makes cornerRadius clip the photo, as in nitro-ui.
              .layout({ height: 110, overflow: "hidden" })
              .style({ cornerRadius: 12, background: Color.system.secondaryBackground, ...(tint === undefined ? {} : { tintColor: tint }) })
              .on("load", ({ byteLength, url }) =>
                ImageMessage.Loaded({ label, byteLength: byteLength ?? 0, url: url ?? "" }))
              .on("error", ({ message }) => ImageMessage.Failed({ label, message })),
            h.text.typography({ fontSize: 13, fontWeight: "semibold" }).layout({ marginTop: 6 }).children(label),
            h.text
              .typography({ fontSize: 12, color: model.status[label]?.startsWith("error") ? Color.system.red : Color.system.secondaryLabel, numberOfLines: 2 })
              .children(model.status[label] ?? (typeof source === "object" && ("uri" in source || "symbol" in source) ? "loading…" : "no load event (bundled)"))
          )
        )
      )
    )
})
