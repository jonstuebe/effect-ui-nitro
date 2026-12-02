// Host side of `h.image`: what nitro-ui's `Image` component (Image.tsx) does
// with its props, plus remote loading with typed load/error events.
import { NitroModules } from "nitro-core"
import { processColor, viewPropsSetters, type ViewDefinitionMap, type ViewSpec } from "nitro-ui-renderer"
import { ImageFactory, ImageLoader } from "nitro-ui-renderer/hybrids"
import type { NitroNode } from "../NitroHost"
import type {
  ImageErrorPayload,
  ImageLoadPayload,
  ImageSource,
  ImageStyle,
  RemoteSource,
  SymbolSource
} from "./Image"

type ImageView = ViewDefinitionMap["Image"]["view"]

// nitro-ui-renderer doesn't export ImageView's constructor; this is what
// its generated `ImageView.cjs` does.
let ImageViewClass: (new() => ImageView) | undefined

export const create = (): ImageView => {
  ImageViewClass ??= NitroModules.getHybridClass<new() => ImageView>("renderer.ImageView")
  return new ImageViewClass()
}

let displayScale = 1
/** The screen's display scale, for sizing remote requests. NitroApp sets it per window. */
export const setDisplayScale = (scale: number) => {
  displayScale = scale
}

const isRemote = (source: ImageSource): source is RemoteSource =>
  typeof (source as RemoteSource).uri === "string"
const isSymbol = (source: ImageSource): source is SymbolSource =>
  typeof (source as SymbolSource).symbol === "string"

// Builders run on every render, so a source is a fresh object each time.
// Compare what identifies it instead.
const sameSource = (a: ImageSource | undefined, b: ImageSource | undefined): boolean => {
  if (a === b) return true
  if (a === undefined || b === undefined) return false
  if (isRemote(a)) return isRemote(b) && a.uri === b.uri
  if (isSymbol(a)) return isSymbol(b) && a.symbol === b.symbol
  return false
}

type Outcome =
  | { readonly _tag: "load"; readonly payload: ImageLoadPayload }
  | { readonly _tag: "error"; readonly payload: ImageErrorPayload }

interface RemoteEntry {
  readonly loader: ImageLoader
  /** Settles once the loader has fetched, which it does when a view first shows it. */
  readonly outcome: Promise<Outcome>
}

// One loader per uri, so views showing the same URL share the download and
// the loader's decoded-image cache. Map order makes this least-recently-used.
const MAX_LOADERS = 64
const loaders = new Map<string, RemoteEntry>()

const remoteEntry = (source: RemoteSource, view: ImageView): RemoteEntry => {
  const cached = loaders.get(source.uri)
  if (cached !== undefined) {
    loaders.delete(source.uri)
    loaders.set(source.uri, cached)
    return cached
  }
  let settle!: (outcome: Outcome) => void
  const outcome = new Promise<Outcome>((resolve) => (settle = resolve))
  const { uri, sized, headers } = source
  const fail = (url: string, status: number | undefined, message: string): never => {
    // Let a later mount try again.
    if (loaders.get(uri) === entry) loaders.delete(uri)
    settle({ _tag: "error", payload: { uri, url, status, message } })
    throw new Error(message)
  }
  const loader = new ImageLoader(async () => {
    // A local file, such as a picked photo: decoded by nitro-ui, which
    // applies its EXIF orientation. It's decoded at full size.
    if (uri.startsWith("file://")) {
      const path = decodeURIComponent(uri.slice("file://".length))
      try {
        const image = await ImageFactory.loadFromFileAsync(path)
        settle({ _tag: "load", payload: { uri, url: uri, byteLength: undefined } })
        return image
      } catch (cause) {
        return fail(uri, undefined, cause instanceof Error ? cause.message : String(cause))
      }
    }
    // The loader calls this when the view first becomes visible, so it has
    // been laid out: request the image at its pixel size.
    const { width, height } = view.getFrame()
    const url = sized !== undefined && width > 0 && height > 0
      ? sized({ width: Math.ceil(width * displayScale), height: Math.ceil(height * displayScale) })
      : uri
    let response: Awaited<ReturnType<typeof fetch>>
    try {
      response = await fetch(url, headers === undefined ? undefined : { headers: { ...headers } })
    } catch (cause) {
      return fail(url, undefined, cause instanceof Error ? cause.message : String(cause))
    }
    if (!response.ok) return fail(url, response.status, `HTTP ${response.status}`)
    const type = response.headers.get("content-type")
    if (type !== null && !type.startsWith("image/")) {
      return fail(url, response.status, `Not an image (${type})`)
    }
    const bytes = await response.arrayBuffer()
    settle({ _tag: "load", payload: { uri, url, byteLength: bytes.byteLength } })
    return bytes
  })
  const entry: RemoteEntry = { loader, outcome }
  loaders.set(uri, entry)
  if (loaders.size > MAX_LOADERS) loaders.delete(loaders.keys().next().value!)
  return entry
}

const dispatchOutcome = (node: NitroNode, source: ImageSource, outcome: Outcome) => {
  // Only if the node still shows this source.
  if (!sameSource(node.props.source as ImageSource | undefined, source)) return
  const events = node.events
  const handler = events?.handlers[outcome._tag]
  if (handler !== undefined) events!.dispatch(outcome._tag, handler, outcome.payload)
}

const setSource = (node: NitroNode, view: ImageView, source: ImageSource | undefined) => {
  const explicitKey = node.props.recyclingKey as string | undefined
  if (source === undefined) {
    view.image = undefined
    return
  }
  if (isRemote(source)) {
    if (explicitKey === undefined) view.recyclingKey = source.uri
    const entry = remoteEntry(source, view)
    view.image = entry.loader
    entry.outcome.then((outcome) => dispatchOutcome(node, source, outcome))
    return
  }
  if (isSymbol(source)) {
    const uri = `symbol:${source.symbol}`
    if (explicitKey === undefined) view.recyclingKey = uri
    let outcome: Outcome
    try {
      view.image = ImageFactory.loadFromSymbol(source.symbol)
      outcome = { _tag: "load", payload: { uri, url: undefined, byteLength: undefined } }
    } catch (cause) {
      view.image = undefined
      const message = cause instanceof Error ? cause.message : String(cause)
      outcome = { _tag: "error", payload: { uri, url: undefined, status: undefined, message } }
    }
    // After this commit, once `setEvents` has run.
    queueMicrotask(() => dispatchOutcome(node, source, outcome))
    return
  }
  view.image = source
}

// nitro-ui's `imageStylePropSetters` isn't exported: shared style keys go
// through `viewPropsSetters.style`, and these two are ported from it.
const setImageStyle = (view: ImageView, next: ImageStyle | undefined, prev: ImageStyle | undefined) => {
  const { tintColor, filter, ...shared } = next ?? {}
  const { tintColor: prevTint, filter: prevFilter, ...prevShared } = prev ?? {}
  viewPropsSetters.style?.(view, shared, prevShared)
  if (tintColor !== prevTint) {
    view.setTintColor(tintColor === undefined ? undefined : processColor(tintColor))
  }
  if (JSON.stringify(filter) !== JSON.stringify(prevFilter)) {
    view.setDropShadows(
      (filter ?? []).map(({ dropShadow }) => ({
        offsetX: dropShadow.offsetX,
        offsetY: dropShadow.offsetY,
        standardDeviation: dropShadow.standardDeviation ?? 0,
        color: processColor(dropShadow.color)
      }))
    )
  }
}

/**
 * Applies an image prop. Returns false for props it leaves to the host
 * (`layout`).
 */
export const setProp = (node: NitroNode, name: string, value: unknown, prev: unknown): boolean => {
  const view = node.view as ViewSpec as ImageView
  switch (name) {
    case "style":
      setImageStyle(view, value as ImageStyle, prev as ImageStyle)
      return true
    case "source":
      if (!sameSource(value as ImageSource | undefined, prev as ImageSource | undefined)) {
        setSource(node, view, value as ImageSource | undefined)
      }
      return true
    case "resizeMode":
      view.resizeMode = value as ImageView["resizeMode"]
      return true
    case "decodeSize":
      view.decodeSize = value as ImageView["decodeSize"]
      return true
    case "recyclingKey": {
      const source = node.props.source as ImageSource | undefined
      view.recyclingKey = (value as string | undefined) ??
        (source !== undefined && isRemote(source) ? source.uri : undefined)
      return true
    }
  }
  return false
}
