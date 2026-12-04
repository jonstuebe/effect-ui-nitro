// SVG as elements: an inline icon tinted with a dynamic color, a remote
// drawing, a file written with FileSystem and read back by URI, sources
// that fail with each typed error, a drawing resized to show it stays
// sharp, and a progress ring and bar chart drawn from the model. The native
// side is Modules/Svg.
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import * as FileSystem from "../effect-ui-nitro/FileSystem"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import * as Svg from "../effect-ui-nitro/Svg"

// A single-color star, drawn in black: the tint recolors it.
const starXml =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`

// Two colors and a curve, wider than tall, so the fit modes differ.
const badgeXml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">
  <rect x="2" y="2" width="196" height="96" rx="20" fill="#5856d6"/>
  <circle cx="50" cy="50" r="30" fill="#ffcc00"/>
  <path d="M95 70 Q130 10 180 60" stroke="#ffffff" stroke-width="8" fill="none" stroke-linecap="round"/>
</svg>`

const sources = {
  // The W3C's SVG logo: a viewBox, percent sizes and <use> references.
  remote: { uri: "https://www.w3.org/Icons/SVG/svg-logo-v.svg" },
  // Not closed: no renderer parses it.
  badXml: { xml: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0 L10 10"` },
  notFound: { uri: "https://www.w3.org/Icons/SVG/does-not-exist.svg" },
  badScheme: { uri: "ftp://example.com/icon.svg" }
} as const

const BrokenId = Schema.Literals(["badXml", "notFound", "missingFile", "badScheme"])
type BrokenId = typeof BrokenId.Type
const brokenTitles: { readonly [K in BrokenId]: string } = {
  badXml: "Bad XML",
  notFound: "HTTP 404",
  missingFile: "No file",
  badScheme: "ftp://"
}

const fileName = "svg-demo-badge.svg"
const fileUri = () => FileSystem.Paths.join(FileSystem.Paths.cache, fileName)
const missingFileUri = () => FileSystem.Paths.join(FileSystem.Paths.cache, "svg-demo-missing.svg")

const sizes = [24, 48, 96, 192, 300] as const
const fits = Svg.ContentFit.literals
const datasets = [[3, 7, 4, 9, 5], [8, 2, 6, 3, 10], [5, 5, 9, 1, 7]] as const

const accent = Color.dynamic("#ff3b30", "#ff9f0a")

const SvgDemoMessage = UiSchema.TaggedEnum({
  ClickedTint: {},
  ClickedSize: { by: Schema.Number },
  ClickedFit: {},
  ClickedBroken: { source: BrokenId },
  ClickedWriteFile: {},
  WroteFile: { uri: Schema.String },
  WriteFailed: { message: Schema.String },
  ClickedProgress: { by: Schema.Number },
  ClickedNextData: {},
  Loaded: { which: Schema.String, width: Schema.Number, height: Schema.Number },
  Failed: { which: Schema.String, error: Svg.SvgError }
})

// Without `onPress`, the button is dimmed and does nothing.
const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg | undefined) => {
  const box = h.view
    .layout({ flex: 1, paddingVertical: 10, paddingHorizontal: 8, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill, opacity: onPress === undefined ? 0.5 : 1 })
  return (onPress === undefined ? box : box.on("press", onPress))
    .children(h.text.typography({ fontSize: 15, color: Color.system.blue }).children(label))
}

const describeError = (error: Svg.SvgError): string =>
  error._tag === "InvalidSvg"
    ? `InvalidSvg: ${error.message}`
    : `SvgLoadFailed${error.status === undefined ? "" : ` (${error.status})`}: ${error.message}`

const describeOutcome = (outcome: string | undefined) => outcome ?? "Loading…"

export const SvgDemo = NitroUi.component({
  name: "SvgDemo",
  model: Schema.Struct({
    tinted: Schema.Boolean,
    size: Schema.Number,
    fit: Svg.ContentFit,
    broken: BrokenId,
    file: Schema.optional(Schema.String),
    fileResult: Schema.String,
    progress: Schema.Number,
    dataset: Schema.Number,
    // Last load or error text per drawing, by name.
    outcomes: Schema.Record(Schema.String, Schema.String)
  }),
  message: SvgDemoMessage
}).make({
  init: () => ({
    tinted: true,
    size: 2,
    fit: "contain" as const,
    broken: "badXml" as const,
    fileResult: "No file written yet.",
    progress: 0.4,
    dataset: 0,
    outcomes: {}
  }),
  update: {
    ClickedTint: ($) => $.evolve({ tinted: !$.model.tinted }),
    ClickedSize: ($, { by }) => $.evolve({ size: Math.min(Math.max($.model.size + by, 0), sizes.length - 1) }),
    ClickedFit: ($) => $.evolve({ fit: fits[(fits.indexOf($.model.fit) + 1) % fits.length]! }),
    ClickedBroken: ($, { source }) => {
      const { broken: _, ...outcomes } = $.model.outcomes
      return $.evolve({ broken: source, outcomes })
    },
    ClickedWriteFile: ($) =>
      $.run(
        FileSystem.WriteFile.make({ uri: fileUri(), contents: badgeXml }).pipe(Command.match({
          onSuccess: (uri) => SvgDemoMessage.WroteFile({ uri }),
          onFailure: (error) => SvgDemoMessage.WriteFailed({ message: error.message })
        }))
      ),
    WroteFile: ($, { uri }) => $.evolve({ file: uri, fileResult: `Wrote ${fileName}; drawing it from its file:// URI.` }),
    WriteFailed: ($, { message }) => $.evolve({ fileResult: `Couldn't write the file: ${message}` }),
    ClickedProgress: ($, { by }) =>
      $.evolve({ progress: Math.round(Math.min(Math.max($.model.progress + by, 0), 1) * 100) / 100 }),
    ClickedNextData: ($) => $.evolve({ dataset: ($.model.dataset + 1) % datasets.length }),
    Loaded: ($, { which, width, height }) =>
      $.evolve({ outcomes: { ...$.model.outcomes, [which]: `Loaded, ${Math.round(width)} × ${Math.round(height)}` } }),
    Failed: ($, { which, error }) => $.evolve({ outcomes: { ...$.model.outcomes, [which]: describeError(error) } })
  },
  view: (h, model) => {
    const { tinted, fit, broken, file, progress, outcomes } = model
    const size = sizes[model.size]!
    const brokenSource = broken === "missingFile" ? { uri: missingFileUri() } : sources[broken]
    const outcome = (which: string) =>
      h.text.typography({ fontSize: 15 }).children(describeOutcome(outcomes[which]))
    const track = (which: string, element: Svg.SvgImageElement<typeof SvgDemoMessage.Type>) =>
      element
        .on("load", ({ width, height }) => SvgDemoMessage.Loaded({ which, width, height }))
        .on("error", ({ error }) => SvgDemoMessage.Failed({ which, error }))
    const heading = (text: string) => h.text.typography({ fontSize: 13, fontWeight: "semibold", color: Color.system.secondaryLabel }).children(text.toUpperCase())

    // The ring: a track, and an arc whose dash is the progress, started at 12 o'clock.
    const radius = 40
    const circumference = 2 * Math.PI * radius
    const bars = datasets[model.dataset]!
    const max = Math.max(...bars)

    return h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "SwiftDraw on iOS, AndroidSVG on Android, drawn as vectors at the view's size. Shapes come from the model."
        ),

        heading("Inline XML, tinted"),
        h.view.layout({ flexDirection: "row", gap: 16, alignItems: "center" }).children(
          track("star", Svg.image(h).source({ xml: starXml }).tintColor(tinted ? accent : undefined))
            .layout({ width: 48, height: 48 }),
          h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).layout({ flex: 1 }).children(
            tinted ? "Red in light mode, orange in dark mode." : "Untinted: the SVG's own black."
          )
        ),
        outcome("star"),
        h.view.layout({ flexDirection: "row", gap: 8 }).children(
          Button(h, `Tint: ${tinted ? "on" : "off"}`, SvgDemoMessage.ClickedTint())
        ),

        heading("Remote"),
        track("remote", Svg.image(h).source(sources.remote)).layout({ width: "100%", height: 200 }),
        outcome("remote"),

        heading("Sharp at any size"),
        h.view.layout({ height: 300, alignItems: "center", justifyContent: "center" }).children(
          track("scaled", Svg.image(h).source({ xml: badgeXml }).contentFit(fit))
            .layout({ width: size, height: size })
            .style({ background: Color.system.secondaryBackground })
        ),
        h.text.typography({ fontSize: 15 }).children(`Box ${size} × ${size} pt · Fit: ${fit}`),
        h.view.layout({ flexDirection: "row", gap: 8 }).children(
          Button(h, "Smaller", model.size > 0 ? SvgDemoMessage.ClickedSize({ by: -1 }) : undefined),
          Button(h, "Bigger", model.size < sizes.length - 1 ? SvgDemoMessage.ClickedSize({ by: 1 }) : undefined),
          Button(h, `Fit: ${fit}`, SvgDemoMessage.ClickedFit())
        ),

        heading("From a file"),
        // Button's flex: 1 is for rows; straight in the column it has no height to grow into.
        h.view.layout({ flexDirection: "row" }).children(
          Button(h, "Write SVG file", h.isRunning(FileSystem.WriteFile) ? undefined : SvgDemoMessage.ClickedWriteFile())
        ),
        h.text.typography({ fontSize: 15 }).children(model.fileResult),
        file !== undefined && track("file", Svg.image(h).source({ uri: file })).layout({ width: 160, height: 80 }),
        file !== undefined && outcome("file"),

        heading("Typed errors"),
        h.view.layout({ flexDirection: "row", gap: 8 }).children(
          ...BrokenId.literals.map((id) =>
            Button(h, `${id === broken ? "● " : ""}${brokenTitles[id]}`, SvgDemoMessage.ClickedBroken({ source: id }))
          )
        ),
        track("broken", Svg.image(h).source(brokenSource))
          .layout({ width: 48, height: 48 })
          .style({ background: Color.system.secondaryBackground, cornerRadius: 8 }),
        outcome("broken"),

        heading("Shapes from the model"),
        h.view.layout({ flexDirection: "row", gap: 16, alignItems: "center" }).children(
          Svg.svg(h).viewBox([0, 0, 100, 100]).layout({ width: 120, height: 120 }).children(
            Svg.circle({ cx: 50, cy: 50, r: radius, fill: "none", stroke: Color.system.fill, strokeWidth: 10 }),
            Svg.circle({
              cx: 50,
              cy: 50,
              r: radius,
              fill: "none",
              stroke: accent,
              strokeWidth: 10,
              strokeLinecap: "round",
              strokeDasharray: [circumference * progress, circumference],
              transform: "rotate(-90 50 50)"
            }),
            Svg.text(
              { x: 50, y: 57, fontSize: 20, fontWeight: "bold", textAnchor: "middle", fill: Color.system.label },
              `${Math.round(progress * 100)}%`
            )
          ),
          Svg.svg(h).viewBox([0, 0, 110, 100]).layout({ flex: 1, height: 120 }).children(
            Svg.line({ x1: 0, y1: 99, x2: 110, y2: 99, stroke: Color.system.separator, strokeWidth: 1 }),
            Svg.g(
              { fill: Color.system.blue },
              bars.map((value, i) => {
                const height = (value / max) * 90
                return Svg.rect({ x: 4 + i * 21, y: 98 - height, width: 16, height, rx: 3 })
              })
            )
          )
        ),
        h.text.typography({ fontSize: 15 }).children(`Progress ${Math.round(progress * 100)}% · Bars ${bars.join(", ")}`),
        h.view.layout({ flexDirection: "row", gap: 8 }).children(
          Button(h, "−10%", progress > 0 ? SvgDemoMessage.ClickedProgress({ by: -0.1 }) : undefined),
          Button(h, "+10%", progress < 1 ? SvgDemoMessage.ClickedProgress({ by: 0.1 }) : undefined),
          Button(h, "Next data", SvgDemoMessage.ClickedNextData())
        )
      )
    )
  }
})
