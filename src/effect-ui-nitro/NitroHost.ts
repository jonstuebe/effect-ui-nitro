// An Effect UI `Renderer.Host` that builds nitro-ui's native views directly.
// It does what nitro-ui's React host config does (NitroRendererHostConfig.ts),
// minus React: create views, set props through nitro-ui's own prop setters,
// mirror the tree into nitro-ui's layout engine, and lay out after each commit.
import type { Renderer } from "@effect/ui"
import type {} from "nitro-ui-layout"
import {
  Application,
  getViewLayoutNode,
  processColor,
  TapGestureRecognizer,
  viewPropsSetters,
  type ViewSpec
} from "nitro-ui-renderer"
import { Label, type ViewController } from "nitro-ui-renderer/hybrids"
import * as Color from "./Color"
import * as NitroUi from "./NitroUi"
import * as ImageHost from "./elements/ImageHost"
import type { ColorSchemeName, Source } from "./NitroEnvironment"

/**
 * What an element module (such as `navigation/TabsHost.ts`) gets from the
 * host it extends.
 */
export interface ExtensionContext {
  /** The controller of the window's root view. */
  readonly rootController: ViewController | undefined
  readonly requestLayout: () => void
  /** The window's color scheme now. Color props arrive already resolved. */
  readonly colorScheme: () => ColorSchemeName
}

/**
 * Host handling for a tag defined outside this file. `setProp` returns
 * whether it handled the prop; the shared `layout`/`style` setters run when
 * it doesn't. `commit` runs at the start of every commit, before layout.
 */
export interface ElementExtension {
  /** `props` are the element's first props, for options fixed at construction. */
  readonly create: (tag: string, context: ExtensionContext, props: Readonly<Record<string, unknown>>) => NitroNode
  readonly setProp?: (node: NitroNode, name: string, value: unknown, context: ExtensionContext) => boolean
  readonly remove?: (node: NitroNode, context: ExtensionContext) => void
  readonly commit?: (context: ExtensionContext) => void
  /** Runs after every layout pass, to read laid-out frames. */
  readonly afterLayout?: (context: ExtensionContext) => void
  /** The native view this element's children go in, when it isn't `node.view`. */
  readonly childContainer?: (node: NitroNode) => ViewSpec
  /**
   * Takes a child that owns a view instead of attaching it natively. The
   * child is already in `parent.children`.
   */
  readonly adoptChild?: (parent: NitroNode, child: NitroNode) => void
  /** Releases a child `adoptChild` took. It's already out of `parent.children`. */
  readonly releaseChild?: (parent: NitroNode, child: NitroNode) => void
  /** Called after the element's handlers are stored in `node.events`. */
  readonly setEvents?: (node: NitroNode, handlers: Renderer.Events["handlers"]) => void
  /**
   * When true, the host keeps this element's children in the node tree and
   * the layout tree but leaves its native view's children to the extension,
   * which applies them in `commit` (the stack batches screen changes so
   * UIKit sees one transition per commit).
   */
  readonly managesChildren?: boolean
  /**
   * The view controller this element's content lives in, for elements that
   * own one (a stack or tab screen). Navigators nested inside attach to it.
   */
  readonly controllerOf?: (node: NitroNode) => ViewController | undefined
  /**
   * A navigator attached to (`true`) or left (`false`) this element's
   * controller. A nested navigator lays itself out under the bars and
   * home indicator, so the owner should stop insetting its content.
   */
  readonly navigatorAttached?: (node: NitroNode, attached: boolean) => void
  /**
   * This tag's nodes own no native view: they're data an ancestor draws,
   * such as SVG shapes. The host keeps them in the node tree and resolves
   * their colors, and hands their props to `setProp` alone.
   */
  readonly virtual?: boolean
  /** A viewless child of this element was inserted, removed, or had its text changed. */
  readonly contentChanged?: (node: NitroNode) => void
}

const extensions = new Map<string, ElementExtension>()

/**
 * The controller a navigator under `node` should attach to: the nearest
 * ancestor element that owns one, else the window's root controller.
 * `undefined` while `node` isn't in the tree.
 */
export const enclosingController = (node: NitroNode, context: ExtensionContext): ViewController | undefined =>
  enclosingOwner(node, context)?.controller

const enclosingOwner = (
  node: NitroNode,
  context: ExtensionContext
): { readonly controller: ViewController | undefined; readonly owner: NitroNode | undefined } | undefined => {
  for (let at = node.parent; at !== undefined; at = at.parent) {
    const controller = extensions.get(at.tag)?.controllerOf?.(at)
    if (controller !== undefined) return { controller, owner: at }
    if (at.tag === "root") return { controller: context.rootController, owner: undefined }
  }
  return undefined
}

/**
 * For a navigator about to attach: its parent controller, as
 * `enclosingController`, and the element that owns it, which is told a
 * navigator now lives in it. Call the returned `detach` when the
 * navigator leaves. `undefined` while `node` isn't in the tree.
 */
export const attachNavigator = (
  node: NitroNode,
  context: ExtensionContext
): { readonly controller: ViewController; readonly detach: () => void } | undefined => {
  const found = enclosingOwner(node, context)
  if (found?.controller === undefined) return undefined
  const owner = found.owner
  const notify = owner === undefined ? undefined : extensions.get(owner.tag)?.navigatorAttached
  notify?.(owner!, true)
  return { controller: found.controller, detach: () => notify?.(owner!, false) }
}

/** Registers host handling for an element tag. */
export const registerElement = (tag: string, extension: ElementExtension): void => {
  extensions.set(tag, extension)
}

/**
 * A node of the tree Effect UI renders. Elements own a native view. Text
 * nodes don't: native has no text node, so a `text` element's Label shows
 * the joined text of its text children.
 */
export class NitroNode {
  parent: NitroNode | undefined = undefined
  readonly children: Array<NitroNode> = []
  /** Props as the view set them, `Color.DynamicColor`s included. */
  readonly props: Record<string, unknown> = {}
  /** Props as native got them, each `Color.DynamicColor` resolved. */
  readonly resolved: Record<string, unknown> = {}
  /** Names of props that hold a `Color.DynamicColor`, to repaint when the scheme changes. */
  readonly themed: Set<string> = new Set()
  events: Renderer.Events | undefined = undefined
  tap: TapGestureRecognizer | undefined = undefined
  constructor(
    readonly tag: string,
    readonly view: ViewSpec | undefined,
    public text: string | undefined = undefined
  ) {}
}

const isLabel = (node: NitroNode): boolean => node.tag === "text"

// Typography after resolving: every color is a fixed nitro-ui color.
type ResolvedTypography = Partial<Record<keyof NitroUi.Typography, any>>

// Text with no color follows the scheme, as UILabel's default `label` color does.
let defaultTextColor = processColor(Color.resolve(Color.system.label, "light"))

const typographySetters: {
  [K in keyof NitroUi.Typography]-?: (label: Label, value: any) => void
} = {
  fontSize: (label, v) => (label.fontSize = v ?? 17),
  fontWeight: (label, v) => (label.fontWeight = v ?? "regular"),
  color: (label, v) => (label.color = v === undefined ? defaultTextColor : processColor(v)),
  textAlign: (label, v) => (label.textAlign = v),
  lineHeight: (label, v) => (label.lineHeight = v),
  numberOfLines: (label, v) => (label.numberOfLines = v ?? 0),
  ellipsizeMode: (label, v) => (label.ellipsizeMode = v ?? "tail"),
  font: (label, v) => (label.font = v)
}

const setTypography = (
  label: Label,
  next: ResolvedTypography | undefined,
  prev: ResolvedTypography | undefined
) => {
  const keys = new Set([...Object.keys(prev ?? {}), ...Object.keys(next ?? {})])
  for (const key of keys) {
    const k = key as keyof NitroUi.Typography
    if (next?.[k] === prev?.[k]) continue
    ;(typographySetters[k] as (label: Label, value: unknown) => void)(label, next?.[k])
  }
}

const ancestorLabel = (node: NitroNode | undefined): NitroNode | undefined =>
  node !== undefined && isLabel(node) ? node : undefined

const refreshLabel = (node: NitroNode | undefined) => {
  if (node === undefined || !isLabel(node)) return
  let text = ""
  for (const child of node.children) text += child.text ?? ""
  ;(node.view as Label).text = text
}

// The next sibling at or after `index` that owns a native view.
const nativeRefAt = (parent: NitroNode, index: number): NitroNode | undefined => {
  for (let i = index; i < parent.children.length; i++) {
    if (parent.children[i]!.view !== undefined) return parent.children[i]
  }
  return undefined
}

// A text or virtual child of `parent` came, went or changed.
const viewlessChanged = (parent: NitroNode) => {
  refreshLabel(parent)
  extensions.get(parent.tag)?.contentChanged?.(parent)
}

const managesChildren = (node: NitroNode): boolean => extensions.get(node.tag)?.managesChildren === true

const detach = (node: NitroNode) => {
  const parent = node.parent
  if (parent === undefined) return
  parent.children.splice(parent.children.indexOf(node), 1)
  node.parent = undefined
  if (node.view === undefined) return viewlessChanged(parent)
  const extension = extensions.get(parent.tag)
  if (extension?.releaseChild !== undefined) return extension.releaseChild(parent, node)
  const parentView = extension?.childContainer?.(parent) ?? parent.view!
  if (!managesChildren(parent)) parentView.removeChild(node.view)
  nitroLayout.NLRemoveChild(getViewLayoutNode(parentView), getViewLayoutNode(node.view))
}

// Whether `node` is still attached under the window's root.
const inTree = (node: NitroNode): boolean => {
  let at: NitroNode | undefined = node
  while (at !== undefined) {
    if (at.tag === "root") return true
    at = at.parent
  }
  return false
}

/**
 * `colorScheme` is the window's light/dark source (`NitroEnvironment`'s);
 * omitted, the host stays light.
 */
export const make = (
  rootView: ViewSpec,
  rootController?: ViewController,
  colorScheme?: Source<ColorSchemeName>
) => {
  const root = new NitroNode("root", rootView)
  const dirty = new Set<ViewSpec>()
  let scheme: ColorSchemeName = "light"
  try {
    scheme = colorScheme?.get() ?? "light"
  } catch {
    // nitro-ui can't tell before the app's first window exists; stay light
    // until the first change.
  }
  // Nodes with a dynamic color prop, and every text node (its default color
  // follows the scheme). Pruned of removed nodes on each scheme change.
  const themedNodes = new Set<NitroNode>()
  const textNodes = new Set<NitroNode>()

  const paintRoot = () => {
    defaultTextColor = processColor(Color.resolve(Color.system.label, scheme))
    rootView.setBackgroundColor(processColor(Color.resolve(Color.system.background, scheme)))
  }
  paintRoot()

  const performLayout = () => {
    const { width, height } = rootView.getFrame()
    const node = getViewLayoutNode(rootView)
    nitroLayout.NLSolve(node, width, height)
    nitroLayout.NLApplyLayout(node)
    for (const extension of extensions.values()) extension.afterLayout?.(context)
  }

  let layoutPending = false
  const requestLayout = () => {
    if (layoutPending) return
    layoutPending = true
    queueMicrotask(() => {
      layoutPending = false
      performLayout()
    })
  }

  const context: ExtensionContext = { rootController, requestLayout, colorScheme: () => scheme }

  // Sets one prop natively from its resolved value.
  const apply = (node: NitroNode, name: string, value: unknown, prev: unknown) => {
    const view = node.view
    if (view === undefined) return void extensions.get(node.tag)?.setProp?.(node, name, value, context)
    if (node.tag === "image" && ImageHost.setProp(node, name, value, prev)) return void dirty.add(view)
    const handled = extensions.get(node.tag)?.setProp?.(node, name, value, context) === true
    if (handled) {
      // An element module set it.
    } else if (name === "layout") viewPropsSetters.layout?.(view, value as any, prev as any)
    else if (name === "style") viewPropsSetters.style?.(view, value as any, prev as any)
    else if (name === "typography" && isLabel(node)) {
      setTypography(view as Label, value as ResolvedTypography, prev as ResolvedTypography)
    }
    dirty.add(view)
  }

  // Resolves a prop's colors in the current scheme and sets it if native's copy changed.
  const resolveAndApply = (node: NitroNode, name: string) => {
    const prev = node.resolved[name]
    const { value, dynamic } = Color.resolveDeep(node.props[name], scheme)
    node.resolved[name] = value
    if (dynamic) {
      node.themed.add(name)
      themedNodes.add(node)
    } else if (node.themed.delete(name) && node.themed.size === 0) {
      themedNodes.delete(node)
    }
    if (value !== prev) apply(node, name, value, prev)
  }

  // A new scheme: repaint the root, every dynamic prop, and text using the default color.
  const repaint = () => {
    paintRoot()
    for (const node of themedNodes) {
      if (!inTree(node)) {
        themedNodes.delete(node)
        continue
      }
      for (const name of node.themed) resolveAndApply(node, name)
    }
    for (const node of textNodes) {
      if (!inTree(node)) {
        textNodes.delete(node)
        continue
      }
      const typography = node.resolved.typography as ResolvedTypography | undefined
      if (typography?.color === undefined) (node.view as Label).color = defaultTextColor
      dirty.add(node.view!)
    }
    host.commit?.()
  }
  colorScheme?.listen((next) => {
    if (next === scheme) return
    scheme = next
    repaint()
  })

  const host: Renderer.Host<NitroNode> = {
    elements: [NitroUi.name],
    controlled: new Set(["value"]),
    runsMounts: false,

    createElement(tag, props) {
      if (tag === "view") return new NitroNode(tag, Application.createView())
      if (tag === "text") {
        const label = new Label()
        label.color = defaultTextColor
        const node = new NitroNode(tag, label)
        textNodes.add(node)
        return node
      }
      if (tag === "image") return new NitroNode(tag, ImageHost.create())
      const extension = extensions.get(tag)
      if (extension !== undefined) return extension.create(tag, context, props)
      throw new Error(`<${tag}> has no nitro-ui view`)
    },
    createText(text) {
      return new NitroNode("#text", undefined, text)
    },
    setText(node, text) {
      node.text = text
      refreshLabel(ancestorLabel(node.parent))
      if (node.parent !== undefined && !isLabel(node.parent)) viewlessChanged(node.parent)
    },
    // Native views have no attributes.
    setAttr() {},
    setProp(node, name, value) {
      if (node.view === undefined && extensions.get(node.tag)?.virtual !== true) return
      node.props[name] = value
      resolveAndApply(node, name)
    },
    insertBefore(parent, node, ref) {
      if (node.parent !== undefined) detach(node)
      const index = ref === undefined ? parent.children.length : parent.children.indexOf(ref)
      parent.children.splice(index, 0, node)
      node.parent = parent
      // Text lives in the parent Label. Other text, such as the empty node a
      // blank view leaves, has nowhere to show. Virtual nodes are their parent's data.
      if (node.view === undefined) return viewlessChanged(parent)
      const extension = extensions.get(parent.tag)
      if (extension?.adoptChild !== undefined) return extension.adoptChild(parent, node)
      const parentView = extension?.childContainer?.(parent) ?? parent.view!
      const before = nativeRefAt(parent, index + 1)
      const parentLayout = getViewLayoutNode(parentView)
      const childLayout = getViewLayoutNode(node.view)
      const native = !managesChildren(parent)
      if (before === undefined) {
        if (native) parentView.appendChild(node.view)
        nitroLayout.NLAppendChild(parentLayout, childLayout)
      } else {
        if (native) parentView.insertBefore(node.view, before.view!)
        nitroLayout.NLInsertBefore(parentLayout, childLayout, getViewLayoutNode(before.view!))
      }
    },
    remove(node) {
      extensions.get(node.tag)?.remove?.(node, context)
      detach(node)
    },
    parentOf: (node) => node.parent,
    nextOf(node) {
      const siblings = node.parent?.children
      return siblings === undefined ? undefined : siblings[siblings.indexOf(node) + 1]
    },
    setEvents(node, handlers, dispatch, options) {
      node.events = { handlers, dispatch, options }
      const view = node.view
      if (view === undefined) return
      const wantsPress = "press" in handlers
      if (wantsPress && node.tap === undefined) {
        const tap = new TapGestureRecognizer()
        // Reads the handler at tap time, so a re-render's new handler wins.
        tap.onTap = () => {
          const events = node.events
          const handler = events?.handlers.press
          if (handler !== undefined) events!.dispatch("press", handler, {})
        }
        node.tap = tap
        view.setGestureRecognizers([tap])
        // UILabel ignores touches unless told otherwise.
        if (isLabel(node)) view.isUserInteractionEnabled = true
      } else if (!wantsPress && node.tap !== undefined) {
        node.tap = undefined
        view.setGestureRecognizers(undefined)
      }
      extensions.get(node.tag)?.setEvents?.(node, handlers)
    },
    // After each render: let views apply batched props, then lay out.
    commit() {
      for (const extension of extensions.values()) extension.commit?.(context)
      for (const view of dirty) view.afterUpdate()
      dirty.clear()
      performLayout()
    }
  }

  const operations: NitroUi.Host["Service"] = {
    measure: (node) => node.view?.getFrameInWindow()
  }

  return { host, root, operations, requestLayout }
}
