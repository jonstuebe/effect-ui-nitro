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
import * as NitroUi from "./NitroUi"
import * as ImageHost from "./elements/ImageHost"

/**
 * What an element module (such as `navigation/TabsHost.ts`) gets from the
 * host it extends.
 */
export interface ExtensionContext {
  /** The controller of the window's root view. */
  readonly rootController: ViewController | undefined
  readonly requestLayout: () => void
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
}

const extensions = new Map<string, ElementExtension>()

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
  readonly props: Record<string, unknown> = {}
  events: Renderer.Events | undefined = undefined
  tap: TapGestureRecognizer | undefined = undefined
  constructor(
    readonly tag: string,
    readonly view: ViewSpec | undefined,
    public text: string | undefined = undefined
  ) {}
}

const isLabel = (node: NitroNode): boolean => node.tag === "text"

const typographySetters: {
  [K in keyof NitroUi.Typography]-?: (label: Label, value: NitroUi.Typography[K]) => void
} = {
  fontSize: (label, v) => (label.fontSize = v ?? 17),
  fontWeight: (label, v) => (label.fontWeight = v ?? "regular"),
  color: (label, v) => (label.color = v === undefined ? 0x000000ff : processColor(v)),
  textAlign: (label, v) => (label.textAlign = v),
  lineHeight: (label, v) => (label.lineHeight = v),
  numberOfLines: (label, v) => (label.numberOfLines = v ?? 0),
  ellipsizeMode: (label, v) => (label.ellipsizeMode = v ?? "tail"),
  font: (label, v) => (label.font = v)
}

const setTypography = (
  label: Label,
  next: NitroUi.Typography | undefined,
  prev: NitroUi.Typography | undefined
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

const managesChildren = (node: NitroNode): boolean => extensions.get(node.tag)?.managesChildren === true

const detach = (node: NitroNode) => {
  const parent = node.parent
  if (parent === undefined) return
  parent.children.splice(parent.children.indexOf(node), 1)
  node.parent = undefined
  if (node.view === undefined) return refreshLabel(parent)
  const extension = extensions.get(parent.tag)
  if (extension?.releaseChild !== undefined) return extension.releaseChild(parent, node)
  const parentView = extension?.childContainer?.(parent) ?? parent.view!
  if (!managesChildren(parent)) parentView.removeChild(node.view)
  nitroLayout.NLRemoveChild(getViewLayoutNode(parentView), getViewLayoutNode(node.view))
}

export const make = (rootView: ViewSpec, rootController?: ViewController) => {
  const root = new NitroNode("root", rootView)
  const dirty = new Set<ViewSpec>()

  const performLayout = () => {
    const { width, height } = rootView.getFrame()
    const node = getViewLayoutNode(rootView)
    nitroLayout.NLSolve(node, width, height)
    nitroLayout.NLApplyLayout(node)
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

  const context: ExtensionContext = { rootController, requestLayout }

  const host: Renderer.Host<NitroNode> = {
    elements: [NitroUi.name],
    controlled: new Set(["value"]),
    runsMounts: false,

    createElement(tag, props) {
      if (tag === "view") return new NitroNode(tag, Application.createView())
      if (tag === "text") return new NitroNode(tag, new Label())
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
    },
    // Native views have no attributes.
    setAttr() {},
    setProp(node, name, value) {
      const view = node.view
      if (view === undefined) return
      const prev = node.props[name]
      node.props[name] = value
      if (node.tag === "image" && ImageHost.setProp(node, name, value, prev)) return void dirty.add(view)
      const handled = extensions.get(node.tag)?.setProp?.(node, name, value, context) === true
      if (handled) {
        // An element module set it.
      } else if (name === "layout") viewPropsSetters.layout?.(view, value as any, prev as any)
      else if (name === "style") viewPropsSetters.style?.(view, value as any, prev as any)
      else if (name === "typography" && isLabel(node)) {
        setTypography(view as Label, value as NitroUi.Typography, prev as NitroUi.Typography)
      }
      dirty.add(view)
    },
    insertBefore(parent, node, ref) {
      if (node.parent !== undefined) detach(node)
      const index = ref === undefined ? parent.children.length : parent.children.indexOf(ref)
      parent.children.splice(index, 0, node)
      node.parent = parent
      // Text lives in the parent Label. Other text, such as the empty node a
      // blank view leaves, has nowhere to show.
      if (node.view === undefined) return refreshLabel(parent)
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
