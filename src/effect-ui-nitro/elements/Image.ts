// `h.image`: nitro-ui's `Image` component (an `ImageView`) as an Effect UI
// element. Prop types come from nitro-ui's own `ImageProps`/`ImageStyleProps`.
import { View } from "@effect/ui"
import type { ImageProps, ImageStyleProps, ViewProps } from "nitro-ui-renderer"
import type { Image as NativeImage, ImageLoader } from "nitro-ui-renderer/hybrids"
import type { NitroNode } from "../NitroHost"
import type { Themed } from "../Color"

/** nitro-ui's layout props (flex, width, margins...). */
export type ImageLayout = NonNullable<ViewProps["layout"]>
/** nitro-ui's image style: shared style (cornerRadius, background...) plus `tintColor` and `filter`. */
export type ImageStyle = ImageStyleProps
/** How the image fits the view: `cover` (default), `contain`, `center` or `stretch`. */
export type ResizeMode = NonNullable<ImageProps["resizeMode"]>
/** Decode for the view's pixel size (`view`, default) or at full resolution (`original`). */
export type DecodeSize = NonNullable<ImageProps["decodeSize"]>

/** An image's size in pixels: its laid-out size times the screen's display scale. */
export interface PixelSize {
  readonly width: number
  readonly height: number
}

/**
 * An image downloaded over HTTP, or read from a `file://` URI. Views showing
 * the same `uri` share one loader and one download.
 */
export interface RemoteSource {
  /** The image's identity and, without `sized`, the URL to fetch. Also the default `recyclingKey`. */
  readonly uri: string
  /**
   * Builds the URL to fetch from the view's size in pixels, so the request
   * asks the image service for display size instead of the original
   * (see the nitro-ui-performance skill). Called when the view first becomes
   * visible; falls back to `uri` while the view has no size.
   */
  readonly sized?: ((size: PixelSize) => string) | undefined
  /** Request headers. */
  readonly headers?: Readonly<Record<string, string>> | undefined
}

/** An SF Symbol by name. iOS only. */
export interface SymbolSource {
  readonly symbol: string
}

/**
 * What an image shows:
 * - a `RemoteSource` (`{ uri }`),
 * - a bundled asset: `import icon from "./icon.png"` gives an `ImageLoader`,
 *   as do loaders you construct yourself,
 * - an SF Symbol (`{ symbol }`, iOS),
 * - an in-memory nitro `Image`.
 */
export type ImageSource = RemoteSource | SymbolSource | ImageLoader | NativeImage

/** An image finished downloading. Remote and symbol sources only. */
export interface ImageLoadPayload {
  /** The source's `uri`, or `symbol:<name>` for a symbol. */
  readonly uri: string
  /** The URL actually requested (after `sized`). `undefined` for a symbol. */
  readonly url: string | undefined
  /** Size of the downloaded bytes. `undefined` for a symbol. */
  readonly byteLength: number | undefined
}

/** An image failed to download or isn't an image. Remote and symbol sources only. */
export interface ImageErrorPayload {
  /** The source's `uri`, or `symbol:<name>` for a symbol. */
  readonly uri: string
  /** The URL actually requested (after `sized`). `undefined` for a symbol. */
  readonly url: string | undefined
  /** The HTTP status when the server answered, otherwise `undefined`. */
  readonly status: number | undefined
  readonly message: string
}

export interface ImageEvents {
  /** A tap, from a nitro-ui `TapGestureRecognizer`. */
  readonly press: {}
  readonly load: ImageLoadPayload
  readonly error: ImageErrorPayload
}

/** `h.image`: a void element, so it has no `children`. */
export class ImageElement<
  out Msg,
  out R = never,
  in out E = ImageEvents,
  out Tag extends string = string
> extends View.ElementBuilder<Msg, R, E, NitroNode, Tag> {
  declare readonly "~With"?: ImageElement<Msg, R | this["~Add"], E, Tag>

  layout(layout: ImageLayout): this {
    return this.prop("layout", layout)
  }

  style(style: Themed<ImageStyle>): this {
    return this.prop("style", style)
  }

  source(source: ImageSource): this {
    return this.prop("source", source)
  }

  resizeMode(mode: ResizeMode): this {
    return this.prop("resizeMode", mode)
  }

  decodeSize(size: DecodeSize): this {
    return this.prop("decodeSize", size)
  }

  /** Defaults to a remote source's `uri`. */
  recyclingKey(key: string): this {
    return this.prop("recyclingKey", key)
  }
}

export const tag = "image"

export const image = new ImageElement(tag)
