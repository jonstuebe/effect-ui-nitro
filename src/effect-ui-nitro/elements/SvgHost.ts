// Host side of `Svg.image(h)`, `Svg.svg(h)` and the shape elements. Both
// roots are the app-local SvgView native view (Modules/Svg), which draws an
// SVG document. Shapes own no native view: they're virtual nodes in the
// host's tree, and at each commit an `svg` root whose shapes changed
// serializes them to SVG markup for its one native view. One view and one
// parse per drawing, instead of a native view per shape.
import { SvgView } from "app-svg"
import { Schema } from "effect"
import { processColor, type ViewSpec } from "nitro-ui-renderer"
import { NitroNode, registerElement } from "../NitroHost"
import { emit } from "./Extension"

export const imageTag = "svgImage"
export const svgTag = "svg"

/** Shape tags and the SVG element each one writes. */
export const shapeTags = {
  svgG: "g",
  svgPath: "path",
  svgRect: "rect",
  svgCircle: "circle",
  svgEllipse: "ellipse",
  svgLine: "line",
  svgPolyline: "polyline",
  svgPolygon: "polygon",
  svgText: "text"
} as const

export type ShapeTag = keyof typeof shapeTags

/** What `source` takes: markup, or a URI to read. */
export type Source = { readonly xml: string } | { readonly uri: string }

/** The markup isn't SVG the platform's renderer can parse. */
export class InvalidSvg extends Schema.TaggedError<InvalidSvg>()("InvalidSvg", {
  message: Schema.String
}) {}

/** The URI couldn't be read: no network, an HTTP error (with `status`), a missing file or an unsupported scheme. */
export class SvgLoadFailed extends Schema.TaggedError<SvgLoadFailed>()("SvgLoadFailed", {
  uri: Schema.String,
  status: Schema.optional(Schema.Number),
  message: Schema.String
}) {}

export const SvgError = Schema.Union([InvalidSvg, SvgLoadFailed])
export type SvgError = typeof SvgError.Type

const asView = (node: NitroNode) => node.view as unknown as SvgView

const fitOf = (value: unknown): SvgView["contentFit"] => (value as SvgView["contentFit"] | undefined) ?? "contain"

const tintOf = (value: unknown): number | undefined =>
  value === undefined ? undefined : processColor(value as string | number)

const create = (tag: string): NitroNode => {
  const view = new SvgView()
  const node = new NitroNode(tag, view as unknown as ViewSpec)
  view.contentFit = "contain"
  // Read the node's handlers at event time, so a re-render's new handler wins.
  view.onLoad = ({ width, height }) => emit(node, "load", { width, height })
  view.onError = ({ kind, message, status }) => {
    const source = node.props.source as Source | undefined
    const error: SvgError = kind === "loadFailed" && source !== undefined && "uri" in source
      ? new SvgLoadFailed({ uri: source.uri, status, message })
      : new InvalidSvg({ message })
    emit(node, "error", { error })
  }
  return node
}

const release = (node: NitroNode) => {
  const view = asView(node)
  view.onLoad = undefined
  view.onError = undefined
}

registerElement(imageTag, {
  create,
  setProp: (node, name, value) => {
    const view = asView(node)
    switch (name) {
      case "source": {
        // A fresh object each render: set only what it holds.
        const source = value as Source | undefined
        const xml = source !== undefined && "xml" in source ? source.xml : undefined
        const uri = source !== undefined && "uri" in source ? source.uri : undefined
        // Clear the old field first, so a switch loads once.
        if (xml === undefined && view.xml !== undefined) view.xml = undefined
        if (uri === undefined && view.uri !== undefined) view.uri = undefined
        if (view.xml !== xml) view.xml = xml
        if (view.uri !== uri) view.uri = uri
        return true
      }
      case "tintColor":
        view.tintColor = tintOf(value)
        return true
      case "contentFit":
        view.contentFit = fitOf(value)
        return true
    }
    return false
  },
  remove: release
})

// `svg` roots whose markup is out of date, rewritten at the next commit.
const stale = new Set<NitroNode>()

const markStale = (node: NitroNode) => {
  for (let at: NitroNode | undefined = node; at !== undefined; at = at.parent) {
    if (at.tag === svgTag) return void stale.add(at)
  }
}

registerElement(svgTag, {
  create,
  setProp: (node, name, value) => {
    const view = asView(node)
    switch (name) {
      case "viewBox":
        markStale(node)
        return true
      case "tintColor":
        view.tintColor = tintOf(value)
        return true
      case "contentFit":
        view.contentFit = fitOf(value)
        return true
    }
    return false
  },
  contentChanged: markStale,
  remove: (node) => {
    stale.delete(node)
    release(node)
  },
  commit: () => {
    for (const root of stale) {
      const xml = serialize(root)
      const view = asView(root)
      // Native compares too, but this skips the bridge for an unchanged drawing.
      if (view.xml !== xml) view.xml = xml
    }
    stale.clear()
  }
})

for (const tag of Object.keys(shapeTags)) {
  registerElement(tag, {
    virtual: true,
    create: (tag) => new NitroNode(tag, undefined),
    setProp: (node) => {
      markStale(node)
      return true
    },
    contentChanged: markStale
  })
}

// Serializing

const escape = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

// Enough precision for any screen, without float noise such as 0.30000000000000004.
const number = (value: number): string => String(Math.round(value * 10000) / 10000)

const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)

/**
 * A paint as SVG 1.1 writes it: `#rrggbb` and a separate opacity, which
 * every renderer reads, where `rgba()` isn't SVG 1.1.
 */
const paint = (value: unknown): { readonly color: string; readonly alpha: number } => {
  if (value === "none") return { color: "none", alpha: 1 }
  const rgba = processColor(value as string | number) >>> 0
  const hex = (rgba >>> 8).toString(16).padStart(6, "0")
  return { color: `#${hex}`, alpha: (rgba & 0xff) / 255 }
}

const attributes = (attrs: Readonly<Record<string, unknown>> | undefined): string => {
  if (attrs === undefined) return ""
  let out = ""
  const opacity: Record<string, number> = {}
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || key === "fillOpacity" || key === "strokeOpacity") continue
    if (key === "fill" || key === "stroke") {
      const { color, alpha } = paint(value)
      out += ` ${key}="${color}"`
      if (alpha < 1) opacity[key] = alpha
      continue
    }
    let text: string
    if (key === "points") {
      text = (value as ReadonlyArray<readonly [number, number]>).map(([x, y]) => `${number(x)},${number(y)}`).join(" ")
    } else if (Array.isArray(value)) {
      text = value.map((item) => typeof item === "number" ? number(item) : String(item)).join(" ")
    } else {
      text = typeof value === "number" ? number(value) : String(value)
    }
    out += ` ${kebab(key)}="${escape(text)}"`
  }
  // A paint's own alpha multiplies with any opacity the shape asked for.
  for (const key of ["fill", "stroke"] as const) {
    const alpha = opacity[key]
    const own = attrs[`${key}Opacity`] as number | undefined
    if (alpha === undefined && own === undefined) continue
    out += ` ${key}-opacity="${number((alpha ?? 1) * (own ?? 1))}"`
  }
  return out
}

const serializeChildren = (node: NitroNode): string => {
  let out = ""
  for (const child of node.children) {
    if (child.tag === "#text") {
      out += escape(child.text ?? "")
      continue
    }
    const name = shapeTags[child.tag as ShapeTag]
    if (name === undefined) continue
    const attrs = child.resolved.attrs as Readonly<Record<string, unknown>> | undefined
    out += `<${name}${attributes(attrs)}>${serializeChildren(child)}</${name}>`
  }
  return out
}

/** The `svg` root's shapes as an SVG document, colors resolved in the current scheme. */
export const serialize = (root: NitroNode): string => {
  const [x, y, width, height] = (root.props.viewBox as readonly [number, number, number, number] | undefined) ??
    [0, 0, 100, 100]
  // width and height too, so both renderers know its size without guessing.
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${number(x)} ${number(y)} ${number(width)} ${number(height)}" width="${number(width)}" height="${number(height)}">${serializeChildren(root)}</svg>`
}
