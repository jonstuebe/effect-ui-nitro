// Liquid Glass from nitro-ui-glass: a glass card and a row of glass shapes
// that merge, over a photo so the material has something to bend. The
// buttons set the model; the glass props follow it. On Android and iOS
// before 26 the glass views are plain views, so they get a fallback
// background there.
import { UiSchema, type View } from "@effect/ui"
import { Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import type { ImageSource, PixelSize } from "../effect-ui-nitro/elements/Image"
import * as Glass from "../effect-ui-nitro/Glass"
import * as NitroUi from "../effect-ui-nitro/NitroUi"

const Effect = Schema.Literals(["regular", "clear", "none"])
const Tint = Schema.Literals(["none", "blue", "pink"])

const GlassDemoMessage = UiSchema.TaggedEnum({
  ClickedEffect: {},
  ClickedInteractive: {},
  ClickedTint: {},
  ClickedPhoto: {},
  ClickedSpread: {}
})

// picsum.photos serves any size, so ask for exactly the pixels we draw.
const photos = [1015, 1025, 1043, 1069] as const
const photo = (id: number): ImageSource => ({
  uri: `https://picsum.photos/id/${id}`,
  sized: ({ width, height }: PixelSize) => `https://picsum.photos/id/${id}/${width}/${height}`
})

const tints: Record<typeof Tint.Type, Color.Color | undefined> = {
  none: undefined,
  blue: Color.dynamic(0x0a84ff66, 0x409cff66),
  pink: Color.dynamic(0xff2d5566, 0xff375f66)
}

// Where the material isn't drawn, a translucent plain background in the tint's
// hue instead: mostly opaque for regular, see-through for clear, none for none.
// No blur: Android only blurs a view's own content (RenderEffect), not what's
// behind it, and a backdrop blur would need a heavy dependency.
const fallbackHues: Record<typeof Tint.Type, readonly [light: number, dark: number]> = {
  none: [0xffffff, 0x1c1c1e],
  blue: [0xcfe4ff, 0x0b3a66],
  pink: [0xffd6de, 0x5c1a2b]
}
const fallbackAlpha: Record<typeof Effect.Type, number | undefined> = { regular: 0xcc, clear: 0x59, none: undefined }
const fallbackBackground = (effect: typeof Effect.Type, tint: typeof Tint.Type): Color.Color | undefined => {
  const alpha = fallbackAlpha[effect]
  if (Glass.isSupported || alpha === undefined) return undefined
  const [light, dark] = fallbackHues[tint]
  // 0xRRGGBBAA, with unsigned shifts so the top byte doesn't go negative.
  return Color.dynamic(((light << 8) | alpha) >>> 0, ((dark << 8) | alpha) >>> 0)
}

const next = <A>(all: ReadonlyArray<A>, current: A): A => all[(all.indexOf(current) + 1) % all.length]!

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg) =>
  h.view
    .layout({ flex: 1, paddingVertical: 12, paddingHorizontal: 8, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill })
    .on("press", onPress)
    .children(h.text.typography({ fontSize: 15, color: Color.system.blue }).children(label))

const Section = <Msg>(h: NitroUi.H<Msg>, title: string) =>
  h.text.layout({ marginTop: 8 }).typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(title)

/** A photo filling a fixed-height stage, with `content` laid over it. */
const Stage = <Msg>(h: NitroUi.H<Msg>, photoId: number, content: View.ElementBuilder<Msg, never, any, any>) =>
  h.view.layout({ height: 300, overflow: "hidden" }).style({ cornerRadius: 20 }).children(
    h.image
      .key(`photo-${photoId}`)
      .source(photo(photoId))
      .resizeMode("cover")
      .layout({ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }),
    content
  )

export const GlassDemo = NitroUi.component({
  name: "GlassDemo",
  model: Schema.Struct({
    effect: Effect,
    interactive: Schema.Boolean,
    tint: Tint,
    photo: Schema.Number,
    spread: Schema.Boolean
  }),
  message: GlassDemoMessage
}).make({
  init: () => ({ effect: "regular" as const, interactive: true, tint: "none" as const, photo: photos[0], spread: false }),
  update: {
    ClickedEffect: ($) => $.evolve({ effect: (e) => next(Effect.literals, e) }),
    ClickedInteractive: ($) => $.evolve({ interactive: (i) => !i }),
    ClickedTint: ($) => $.evolve({ tint: (t) => next(Tint.literals, t) }),
    ClickedPhoto: ($) => $.evolve({ photo: (p) => next(photos, p as (typeof photos)[number]) }),
    ClickedSpread: ($) => $.evolve({ spread: (s) => !s })
  },
  view: (h, { effect, interactive, tint, photo: photoId, spread }) => {
    const glass = () => {
      const view = Glass.view(h).effect(effect).interactive(interactive)
      return tints[tint] === undefined ? view : view.tintColor(tints[tint])
    }
    const fallback = fallbackBackground(effect, tint)
    return h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "nitro-ui-glass, an optional package outside nitro-ui core. Apple's Liquid Glass on iOS 26 and later; elsewhere the views are plain views with a fallback background."
        ),
        h.text.typography({ fontSize: 17 }).children(
          Glass.isSupported ? "Liquid Glass: drawn on this device." : "Liquid Glass: not available here, showing the fallback."
        ),
        Section(h, "A GLASS CARD"),
        Stage(
          h,
          photoId,
          h.view.layout({ flex: 1, justifyContent: "center", padding: 24 }).children(
            glass()
              .style({ cornerRadius: 28, background: fallback })
              .layout({ padding: 20, gap: 6 })
              .children(
                h.text.typography({ fontSize: 22, fontWeight: "bold" }).children("Liquid Glass"),
                h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
                  `effect: ${effect} · tint: ${tint} · ${interactive ? "press me" : "not interactive"}`
                )
              )
          )
        ),
        Section(h, "MERGING SHAPES"),
        Stage(
          h,
          photoId,
          h.view.layout({ flex: 1, justifyContent: "center", alignItems: "center" }).children(
            // Shapes closer than `spacing` (24) render as one piece of glass.
            Glass.container(h)
              .spacing(24)
              .layout({ flexDirection: "row", gap: spread ? 48 : 6 })
              .children(
                ...["a", "b", "c"].map((id) =>
                  glass()
                    .key(id)
                    .style({ cornerRadius: 32, background: fallback })
                    .layout({ width: 64, height: 64 })
                )
              )
          )
        ),
        h.view.layout({ flexDirection: "row", gap: 8, marginTop: 8 }).children(
          Button(h, `Effect: ${effect}`, GlassDemoMessage.ClickedEffect()),
          Button(h, `Tint: ${tint}`, GlassDemoMessage.ClickedTint())
        ),
        h.view.layout({ flexDirection: "row", gap: 8 }).children(
          Button(h, `Interactive: ${interactive ? "on" : "off"}`, GlassDemoMessage.ClickedInteractive()),
          Button(h, spread ? "Merge" : "Spread out", GlassDemoMessage.ClickedSpread())
        ),
        h.view.layout({ flexDirection: "row", gap: 8 }).children(
          Button(h, "Next photo", GlassDemoMessage.ClickedPhoto())
        )
      )
    )
  }
})
