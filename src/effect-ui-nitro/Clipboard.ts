// The system clipboard as Effect UI Commands and a Subscription. nitro-ui
// 0.3.0 has no clipboard API, so the native side is the app-local module in
// Modules/Clipboard, modelled on expo-clipboard.
//
// Each action is a `Command.Service`: components issue `Clipboard.SetString.make(...)`
// and map the result with `Command.match`, the app provides `Clipboard.layer`
// (NitroApp does), and a story or test can swap one in with `toLayer(...)`.
// The same actions are plain Effects too (`getString`, `setString`...), for
// use inside other Effects.
//
// The `has*` checks read only what kinds of content the clipboard holds, so
// they don't show iOS's "pasted from" banner or Android's paste toast. The
// `get*` reads do.
import { Command, Subscription } from "@effect/ui"
import { Clipboard as NativeClipboard, type ClipboardChange } from "app-clipboard"
import { Effect, Layer, Queue, Schema, Stream } from "effect"

/** A kind of content the clipboard holds. */
export const ContentType = Schema.Literals(["plain-text", "url", "image"])
export type ContentType = typeof ContentType.Type

/** An image read from the clipboard. */
export const ClipboardImage = Schema.Struct({
  /** The image as a PNG `data:` URI, ready for an `Image` source. */
  data: Schema.String,
  /** In points on iOS, in pixels on Android. */
  width: Schema.Number,
  height: Schema.Number
})
export type ClipboardImage = typeof ClipboardImage.Type

/** The clipboard couldn't be read or written: an invalid URL, an unreadable image. */
export class ClipboardFailed extends Schema.TaggedError<ClipboardFailed>()("ClipboardFailed", {
  reason: Schema.String
}) {}

let native: NativeClipboard | undefined
const getNative = () => (native ??= new NativeClipboard())

const call = <A>(method: string, run: (clipboard: NativeClipboard) => Promise<A>): Effect.Effect<A, ClipboardFailed> =>
  Effect.tryPromise({
    try: () => run(getNative()),
    catch: (error) => new ClipboardFailed({ reason: nativeReason(method, error) })
  })

/** The clipboard's plain text, or `""` when it holds none. Shows iOS's paste banner. */
export const getString = call("getString", (c) => c.getString())
/** Replaces the clipboard's content with plain text. */
export const setString = (text: string) => call("setString", (c) => c.setString(text))
/** Whether the clipboard holds text, without reading it. */
export const hasString = call("hasString", (c) => c.hasString())
/** The clipboard's http(s) URL, or `undefined` when it holds none. */
export const getUrl = call("getUrl", (c) => c.getUrl())
/** Replaces the clipboard's content with a URL. Fails on one that doesn't parse. */
export const setUrl = (url: string) => call("setUrl", (c) => c.setUrl(url))
/** Whether the clipboard holds a URL, without reading it. */
export const hasUrl = call("hasUrl", (c) => c.hasUrl())
/** The clipboard's image as a PNG, or `undefined` when it holds none. */
export const getImage = call("getImage", (c) => c.getImage()).pipe(
  Effect.map((image) => image && { data: image.data, width: image.width, height: image.height })
)
/** Whether the clipboard holds an image, without reading it. */
export const hasImage = call("hasImage", (c) => c.hasImage())

/** Copies plain text. */
export class SetString extends Command.Service<SetString>()("effect-ui-nitro/Clipboard/SetString", {
  args: { text: Schema.String },
  success: Schema.Void,
  error: ClipboardFailed
}) {
  static readonly layer = this.toLayer(({ text }) => setString(text))
}

/** Reads the clipboard's plain text: `""` when it holds none. */
export class GetString extends Command.Service<GetString>()("effect-ui-nitro/Clipboard/GetString", {
  success: Schema.String,
  error: ClipboardFailed
}) {
  static readonly layer = this.toLayer(() => getString)
}

/** Whether the clipboard holds text, without reading it. */
export class HasString extends Command.Service<HasString>()("effect-ui-nitro/Clipboard/HasString", {
  success: Schema.Boolean,
  error: ClipboardFailed
}) {
  static readonly layer = this.toLayer(() => hasString)
}

/** Copies a URL. Fails with `ClipboardFailed` when it doesn't parse. */
export class SetUrl extends Command.Service<SetUrl>()("effect-ui-nitro/Clipboard/SetUrl", {
  args: { url: Schema.String },
  success: Schema.Void,
  error: ClipboardFailed
}) {
  static readonly layer = this.toLayer(({ url }) => setUrl(url))
}

/** Reads the clipboard's http(s) URL: `undefined` when it holds none. */
export class GetUrl extends Command.Service<GetUrl>()("effect-ui-nitro/Clipboard/GetUrl", {
  success: Schema.UndefinedOr(Schema.String),
  error: ClipboardFailed
}) {
  static readonly layer = this.toLayer(() => getUrl)
}

/** Whether the clipboard holds a URL, without reading it. */
export class HasUrl extends Command.Service<HasUrl>()("effect-ui-nitro/Clipboard/HasUrl", {
  success: Schema.Boolean,
  error: ClipboardFailed
}) {
  static readonly layer = this.toLayer(() => hasUrl)
}

/** Reads the clipboard's image as a PNG: `undefined` when it holds none. */
export class GetImage extends Command.Service<GetImage>()("effect-ui-nitro/Clipboard/GetImage", {
  success: Schema.UndefinedOr(ClipboardImage),
  error: ClipboardFailed
}) {
  static readonly layer = this.toLayer(() => getImage)
}

/** Whether the clipboard holds an image, without reading it. */
export class HasImage extends Command.Service<HasImage>()("effect-ui-nitro/Clipboard/HasImage", {
  success: Schema.Boolean,
  error: ClipboardFailed
}) {
  static readonly layer = this.toLayer(() => hasImage)
}

/** Every clipboard Command. */
export type Services = SetString | GetString | HasString | SetUrl | GetUrl | HasUrl | GetImage | HasImage

/** The live clipboard Commands, on the native module. */
export const layer = Layer.mergeAll(
  SetString.layer,
  GetString.layer,
  HasString.layer,
  SetUrl.layer,
  GetUrl.layer,
  HasUrl.layer,
  GetImage.layer,
  HasImage.layer
)

/**
 * Sends `handler(contentTypes)` whenever the clipboard's content changes,
 * with the kinds of content it now holds (empty once it's cleared). It
 * doesn't read the content, so it shows no paste banner.
 *
 * iOS reports a change made in another app when this app becomes active
 * again; Android 10 and later report changes only while this app has focus.
 *
 * ```ts
 * subscriptions: () => [Clipboard.onChange((contentTypes) => Message.ChangedClipboard({ contentTypes }))]
 * ```
 */
export const onChange = <Msg>(
  handler: (contentTypes: ReadonlyArray<ContentType>) => Msg
): Subscription.Subscription<Msg> =>
  Subscription.make(
    "effect-ui-nitro/clipboardChange",
    Stream.callback<ClipboardChange>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => getNative().addChangeListener((change) => Queue.offerUnsafe(queue, change))),
        (subscription) => Effect.sync(() => subscription.remove())
      )
    ).pipe(Stream.map(({ contentTypes }) => handler(contentTypes)))
  )

/**
 * The native error's own message. Nitro prefixes it with the method
 * (`Clipboard.setUrl(...): `) on iOS, and on Android it's the exception's
 * whole description, its class name and stack trace included.
 */
const nativeReason = (method: string, error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  const firstLine = message.split("\n")[0]!
  return firstLine
    .replace(new RegExp(`^Clipboard\\.${method}\\(\\.\\.\\.\\):\\s*`), "")
    .replace(/^[\w.$]+(Exception|Error):\s*/, "")
}
