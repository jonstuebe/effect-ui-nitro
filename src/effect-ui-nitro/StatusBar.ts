// The status bar, as part of the view. nitro-ui 0.3.0 has no status bar API,
// so the native side is the app-local module in Modules/StatusBar, modelled
// on expo-status-bar.
//
// The usual form is the element, Expo's `<StatusBar />`: a screen puts
// `StatusBar(h).style("light")` among its children and the status bar follows
// it while it's mounted. Several can be mounted at once (a stack keeps the
// screens below the top one); each field comes from the most recently mounted
// element that sets it, so a pushed screen's wins and the one below is
// restored when it pops. With none mounted, the platform's default applies.
//
// `SetStyle` and `SetHidden` are Commands for the rare imperative case, as
// Expo's `setStatusBarStyle`/`setStatusBarHidden`: they apply at once, then
// sit under the mounted elements from the next change of any element on,
// as React Native's static `StatusBar` methods do.
import { Command, View } from "@effect/ui"
import { StatusBar as NativeStatusBar, type StatusBarContent } from "app-statusbar"
import { Effect, Layer, Schema } from "effect"
import { Application, viewPropsSetters } from "nitro-ui-renderer"
import { type ExtensionContext, NitroNode, registerElement } from "./NitroHost"
import type { ColorSchemeName } from "./NitroEnvironment"
import type * as NitroUi from "./NitroUi"

/**
 * The status bar content's color. `auto` follows the color scheme (dark
 * content in light mode, light content in dark mode), live; `light` is light
 * content for a dark background, `dark` dark content for a light one.
 */
export const Style = Schema.Literals(["auto", "light", "dark"])
export type Style = typeof Style.Type

/** How the status bar shows and hides. iOS only: Android always uses its own. */
export const Animation = Schema.Literals(["none", "fade", "slide"])
export type Animation = typeof Animation.Type

/** What one element, or the Commands, ask of the status bar. Unset fields defer to others. */
export interface Appearance {
  /** Defaults to `auto`. */
  readonly style?: Style | undefined
  /** Defaults to false. */
  readonly hidden?: boolean | undefined
  /** The transition for showing and hiding, and whether a style change fades. Defaults to `none`. */
  readonly animation?: Animation | undefined
}

/** The native module failed to change the status bar. */
export class StatusBarFailed extends Schema.TaggedError<StatusBarFailed>()("StatusBarFailed", {
  reason: Schema.String
}) {}

let native: NativeStatusBar | undefined
// Constructed on the first commit, which resets what a previous JS session left.
const getNative = () => (native ??= new NativeStatusBar())

// The mounted elements' requests, in mount order: a Map keeps insertion order.
const mounted = new Map<NitroNode, Appearance>()
// From the Commands: `pending` applies over the elements until they next
// change, then folds into `fallback`, which sits under them.
let fallback: Appearance = {}
let pending: Appearance | undefined
let elementsChanged = false
// The host's color scheme, which follows the window's; read by `auto`.
let colorScheme: () => ColorSchemeName = () => "light"
// What native was last given, to send only changes.
let applied: string | undefined

const merge = (layers: ReadonlyArray<Appearance>): Appearance => {
  const result: { style?: Style; hidden?: boolean; animation?: Animation } = {}
  for (const layer of layers) {
    if (layer.style !== undefined) result.style = layer.style
    if (layer.hidden !== undefined) result.hidden = layer.hidden
    if (layer.animation !== undefined) result.animation = layer.animation
  }
  return result
}

/** The content color `style` asks for in `scheme`. */
export const resolveStyle = (style: Style, scheme: ColorSchemeName): StatusBarContent =>
  style === "auto" ? (scheme === "dark" ? "light" : "dark") : style

const isInTree = (node: NitroNode): boolean => {
  for (let at: NitroNode | undefined = node; at !== undefined; at = at.parent) {
    if (at.tag === "root") return true
  }
  return false
}

// Sends the merged appearance to native when it changed. Runs on every
// commit, which the host also runs when the color scheme changes.
const sync = (): void => {
  for (const node of mounted.keys()) {
    // Removed with an ancestor, so `remove` didn't see it.
    if (!isInTree(node)) {
      mounted.delete(node)
      elementsChanged = true
    }
  }
  if (elementsChanged && pending !== undefined) {
    fallback = merge([fallback, pending])
    pending = undefined
  }
  elementsChanged = false
  const wanted = merge([fallback, ...mounted.values(), ...(pending === undefined ? [] : [pending])])
  const animation = wanted.animation ?? "none"
  const empty = wanted.style === undefined && wanted.hidden === undefined
  const content = resolveStyle(wanted.style ?? "auto", colorScheme())
  const hidden = wanted.hidden ?? false
  const key = empty ? "reset" : `${content}/${hidden}`
  const statusBar = getNative()
  if (key === applied) return
  if (empty) statusBar.reset(animation)
  else statusBar.apply(content, hidden, animation)
  applied = key
}

const syncLogged = (): void => {
  try {
    sync()
  } catch (error) {
    console.warn(`StatusBar: ${nativeReason(error)}`)
  }
}

export const tag = "statusBar"

const appearanceProps = new Set(["style", "hidden", "animation"])

registerElement(tag, {
  create(tag, context: ExtensionContext) {
    // Native views can't be bare, so it's an empty view that takes no room.
    const view = Application.createView()
    viewPropsSetters.layout?.(view, { position: "absolute", width: 0, height: 0 }, undefined)
    view.isUserInteractionEnabled = false
    const node = new NitroNode(tag, view)
    colorScheme = context.colorScheme
    mounted.set(node, {})
    elementsChanged = true
    return node
  },
  setProp(node, name, value) {
    if (!appearanceProps.has(name)) return false
    const current = mounted.get(node)
    if (current === undefined || current[name as keyof Appearance] === value) return true
    mounted.set(node, { ...current, [name]: value })
    elementsChanged = true
    return true
  },
  remove(node) {
    if (mounted.delete(node)) elementsChanged = true
  },
  commit(context) {
    colorScheme = context.colorScheme
    syncLogged()
  }
})

/**
 * One request for the status bar, mounted for as long as it's in the view.
 * It takes no room and has no children.
 */
export class StatusBarElement<
  out Msg,
  out R = never
> extends View.ElementBuilder<Msg, R, {}, NitroNode, typeof tag> {
  declare readonly "~With"?: StatusBarElement<Msg, R | this["~Add"]>

  /** `auto` (the default) follows the color scheme; `light` and `dark` are the content's color. */
  style(style: Style): this {
    return this.prop("style", style)
  }

  /** Hides the status bar while this is the latest element that sets it. */
  hidden(hidden: boolean): this {
    return this.prop("hidden", hidden)
  }

  /** `fade`, `slide` (iOS) or `none` (the default): how it shows and hides, and whether a style change fades. */
  animation(animation: Animation): this {
    return this.prop("animation", animation)
  }
}

/**
 * The status bar element, Expo's `<StatusBar />`. Like `NavStack(h)`, it
 * takes the view's `h` to fix the message type.
 *
 * ```ts
 * h.view.children(StatusBar(h).style("light").hidden(model.fullScreen).animation("fade"), ...)
 * ```
 */
export const StatusBar = <Msg>(_h: NitroUi.H<Msg>): StatusBarElement<Msg> => new StatusBarElement<Msg>(tag)

const command = (appearance: Appearance): Effect.Effect<void, StatusBarFailed> =>
  Effect.try({
    try: () => {
      pending = merge([pending ?? {}, appearance])
      sync()
    },
    catch: (error) => new StatusBarFailed({ reason: nativeReason(error) })
  })

/** Sets the status bar's style now. With `animated`, the change fades. */
export const setStyle = (style: Style, animated = false) =>
  command({ style, animation: animated ? "fade" : "none" })

/** Hides or shows the status bar now, with `animation` (iOS; default `none`). */
export const setHidden = (hidden: boolean, animation: Animation = "none") => command({ hidden, animation })

/** Sets the status bar's style now, as Expo's `setStatusBarStyle`. Mounted elements win from their next change on. */
export class SetStyle extends Command.Service<SetStyle>()("effect-ui-nitro/StatusBar/SetStyle", {
  args: { style: Style, animated: Schema.optional(Schema.Boolean) },
  error: StatusBarFailed
}) {
  static readonly layer = this.toLayer(({ style, animated }) => setStyle(style, animated))
}

/** Hides or shows the status bar now, as Expo's `setStatusBarHidden`. Mounted elements win from their next change on. */
export class SetHidden extends Command.Service<SetHidden>()("effect-ui-nitro/StatusBar/SetHidden", {
  args: { hidden: Schema.Boolean, animation: Schema.optional(Animation) },
  error: StatusBarFailed
}) {
  static readonly layer = this.toLayer(({ hidden, animation }) => setHidden(hidden, animation))
}

/** Every status bar Command. */
export type Services = SetStyle | SetHidden

/** The live status bar Commands, on the native module. */
export const layer = Layer.mergeAll(SetStyle.layer, SetHidden.layer)

/**
 * The native error's own message. Nitro prefixes it with the method
 * (`StatusBar.apply(...): `) on iOS, and on Android it's the exception's
 * whole description, its class name and stack trace included.
 */
const nativeReason = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  const firstLine = message.split("\n")[0]!
  return firstLine
    .replace(/^StatusBar\.\w+\(\.\.\.\):\s*/, "")
    .replace(/^[\w.$]+(Exception|Error):\s*/, "")
}
