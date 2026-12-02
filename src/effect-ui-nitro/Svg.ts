// SVG as elements. nitro-ui 0.3.0 has no SVG, so the native side is the
// app-local SvgView in Modules/Svg: SwiftDraw drawing with Core Graphics on
// iOS, AndroidSVG drawing on a Canvas on Android. Both redraw from the
// vectors at the view's size, so a drawing stays sharp at any scale.
//
// Two layers, modelled on react-native-svg (which Expo uses):
//
// - `Svg.image(h)` draws an SVG document from markup (`{ xml }`, as
//   `SvgXml`) or a URI (`{ uri }`, as `SvgUri`), with expo-image's
//   `contentFit` and `tintColor`, and `load`/`error` events whose error is
//   typed: `InvalidSvg` or `SvgLoadFailed`.
// - `Svg.svg(h)` holds shapes built from the model: `Svg.g`, `path`, `rect`,
//   `circle`, `ellipse`, `line`, `polyline`, `polygon` and `text`, as
//   react-native-svg's `Svg`, `G`, `Path`... Shapes are elements without a
//   native view: the host writes them out as SVG markup for the one native
//   view, so a progress ring is one view however many shapes it has.
//
// Colors take a `Color.dynamic` anywhere, and follow dark mode like the
// rest of the app.
import { View } from "@effect/ui"
import { Schema } from "effect"
import type { NitroNode } from "./NitroHost"
import type * as NitroUi from "./NitroUi"
import type { Color, Themed } from "./Color"
import { imageTag, type ShapeTag, type Source, type SvgError, svgTag } from "./elements/SvgHost"
import { vocabularyName } from "./elements/Extension"

export type { Source }
/** Why an SVG didn't draw: `InvalidSvg` or `SvgLoadFailed`. */
export { InvalidSvg, SvgError, SvgLoadFailed } from "./elements/SvgHost"

/**
 * How the drawing fills its view, as expo-image's `contentFit`:
 * - `contain`: all of it, keeping its aspect ratio, centred (the default).
 * - `cover`: fills the view keeping its aspect ratio, cropping the edges.
 * - `fill`: fills the view, stretching it.
 */
export const ContentFit = Schema.Literals(["contain", "cover", "fill"])
export type ContentFit = typeof ContentFit.Type

/** The drawing's own size, from its `width`/`height` or else its `viewBox`. */
export interface LoadPayload {
  readonly width: number
  readonly height: number
}

export interface ErrorPayload {
  readonly error: SvgError
}

export interface ImageEvents {
  /** The source parsed and is drawing. */
  readonly load: LoadPayload
  /** The source didn't parse or couldn't be read. It draws nothing until the source changes. */
  readonly error: ErrorPayload
}

/** Layout, style, fit and tint, shared by both roots. */
abstract class SvgViewElement<
  out Msg,
  out R,
  in out E,
  out Tag extends string
> extends View.ElementBuilder<Msg, R, E, NitroNode, Tag> {
  /**
   * Give it a size: a `width` and `height`, `flex`, or `aspectRatio`
   * together with a `width` (`aspectRatio` alone gives it no height). It
   * has no intrinsic size.
   */
  layout(layout: NitroUi.Layout): this {
    return this.prop("layout", layout)
  }

  style(style: Themed<NitroUi.Style>): this {
    return this.prop("style", style)
  }

  /** Defaults to `contain`. */
  contentFit(fit: ContentFit): this {
    return this.prop("contentFit", fit)
  }

  /**
   * Draws every non-transparent pixel in this color, keeping its alpha,
   * for single-color icons. `undefined` (the default) keeps the SVG's colors.
   */
  tintColor(color: Color | undefined): this {
    return this.prop("tintColor", color)
  }
}

/** `Svg.image(h)`: a void element, so it has no `children`. */
export class SvgImageElement<out Msg, out R = never> extends SvgViewElement<Msg, R, ImageEvents, typeof imageTag> {
  declare readonly "~With"?: SvgImageElement<Msg, R | this["~Add"]>

  /**
   * `{ xml }`: SVG markup, parsed as it's set. `{ uri }`: an `https://` or
   * `file://` URI, read off the main thread. A new source clears the old
   * drawing straight away.
   */
  source(source: Source | undefined): this {
    return this.prop("source", source)
  }
}

/** An SVG document from markup or a URI. Takes `h` to fix the message type. */
export const image = <Msg>(_h: NitroUi.H<Msg>): SvgImageElement<Msg> => new SvgImageElement<Msg>(imageTag)

// Declarative shapes

/** A fill or stroke: any color, or `"none"`. */
export type Paint = Color | "none"

/** Presentation attributes every shape takes; a `g` passes them on to its children. */
export interface Presentation {
  /** Defaults to black. */
  readonly fill?: Paint | undefined
  readonly fillOpacity?: number | undefined
  readonly fillRule?: "nonzero" | "evenodd" | undefined
  /** Defaults to none. */
  readonly stroke?: Paint | undefined
  readonly strokeWidth?: number | undefined
  readonly strokeOpacity?: number | undefined
  readonly strokeLinecap?: "butt" | "round" | "square" | undefined
  readonly strokeLinejoin?: "miter" | "round" | "bevel" | undefined
  /** Dash and gap lengths, in viewBox units. */
  readonly strokeDasharray?: ReadonlyArray<number> | undefined
  readonly strokeDashoffset?: number | undefined
  readonly opacity?: number | undefined
  /** An SVG transform list, such as `"rotate(-90 50 50)"` or `"translate(10 0) scale(2)"`. */
  readonly transform?: string | undefined
}

export interface PathAttributes extends Presentation {
  /** Path data, such as `"M10 10 L90 90"`. */
  readonly d: string
}

export interface RectAttributes extends Presentation {
  readonly x?: number | undefined
  readonly y?: number | undefined
  readonly width: number
  readonly height: number
  readonly rx?: number | undefined
  readonly ry?: number | undefined
}

export interface CircleAttributes extends Presentation {
  readonly cx?: number | undefined
  readonly cy?: number | undefined
  readonly r: number
}

export interface EllipseAttributes extends Presentation {
  readonly cx?: number | undefined
  readonly cy?: number | undefined
  readonly rx: number
  readonly ry: number
}

export interface LineAttributes extends Presentation {
  readonly x1: number
  readonly y1: number
  readonly x2: number
  readonly y2: number
}

export interface PointsAttributes extends Presentation {
  readonly points: ReadonlyArray<readonly [x: number, y: number]>
}

export interface TextAttributes extends Presentation {
  readonly x?: number | undefined
  readonly y?: number | undefined
  readonly fontSize?: number | undefined
  readonly fontFamily?: string | undefined
  readonly fontWeight?: "normal" | "bold" | number | undefined
  /** Where `x` falls on the text. Defaults to `start`. */
  readonly textAnchor?: "start" | "middle" | "end" | undefined
}

/**
 * A shape. Shapes have no events and no message type of their own, so
 * they're built without `h` and fit in any `Svg.svg(h)`.
 */
export class ShapeElement<out Tag extends ShapeTag = ShapeTag> extends View.ElementBuilder<never, never, {}, NitroNode, Tag> {}

/** What a `g` or `svg` holds: shapes, or nothing. */
export type ShapeInput = ShapeElement | false | null | undefined | ReadonlyArray<ShapeElement | false | null | undefined>

const shape = <Tag extends ShapeTag>(tag: Tag, attrs: object): ShapeElement<Tag> =>
  new ShapeElement<Tag>(tag).prop("attrs", attrs)

const shapesOf = <B extends View.ElementBuilder<any, any, any, any>>(builder: B, shapes: ReadonlyArray<ShapeInput>): B =>
  View.withNoTextContent(builder, shapes as ReadonlyArray<View.Input<any, any>>, vocabularyName)

export const path = (attrs: PathAttributes): ShapeElement<"svgPath"> => shape("svgPath", attrs)
export const rect = (attrs: RectAttributes): ShapeElement<"svgRect"> => shape("svgRect", attrs)
export const circle = (attrs: CircleAttributes): ShapeElement<"svgCircle"> => shape("svgCircle", attrs)
export const ellipse = (attrs: EllipseAttributes): ShapeElement<"svgEllipse"> => shape("svgEllipse", attrs)
export const line = (attrs: LineAttributes): ShapeElement<"svgLine"> => shape("svgLine", attrs)
export const polyline = (attrs: PointsAttributes): ShapeElement<"svgPolyline"> => shape("svgPolyline", attrs)
export const polygon = (attrs: PointsAttributes): ShapeElement<"svgPolygon"> => shape("svgPolygon", attrs)

/** A group: its presentation attributes and transform apply to every child. */
export const g = (attrs: Presentation, ...children: ReadonlyArray<ShapeInput>): ShapeElement<"svgG"> =>
  shapesOf(shape("svgG", attrs), children)

/** Text at `x`, `y` (its baseline). The fonts are the platform's. */
export const text = (attrs: TextAttributes, content: string): ShapeElement<"svgText"> =>
  View.withContent(shape("svgText", attrs), [content])

/** `Svg.svg(h)`: shapes drawn in a `viewBox`, as one native view. */
export class SvgElement<out Msg, out R = never> extends SvgViewElement<Msg, R, {}, typeof svgTag> {
  declare readonly "~With"?: SvgElement<Msg, R | this["~Add"]>

  /** The shapes' coordinate system: `[minX, minY, width, height]`. Defaults to `[0, 0, 100, 100]`. */
  viewBox(viewBox: readonly [minX: number, minY: number, width: number, height: number]): this {
    return this.prop("viewBox", viewBox)
  }

  children(...shapes: ReadonlyArray<ShapeInput>): this {
    return shapesOf(this, shapes)
  }
}

/** A drawing made of shapes from the model. Takes `h` to fix the message type. */
export const svg = <Msg>(_h: NitroUi.H<Msg>): SvgElement<Msg> => new SvgElement<Msg>(svgTag)
