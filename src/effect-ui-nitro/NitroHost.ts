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
import { Label } from "nitro-ui-renderer/hybrids"
import * as NitroUi from "./NitroUi"
import * as TextInputHost from "./elements/TextInputHost"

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

const detach = (node: NitroNode) => {
  const parent = node.parent
  if (parent === undefined) return
  parent.children.splice(parent.children.indexOf(node), 1)
  node.parent = undefined
  if (node.view === undefined) return refreshLabel(parent)
  parent.view!.removeChild(node.view)
  nitroLayout.NLRemoveChild(getViewLayoutNode(parent.view!), getViewLayoutNode(node.view))
}

export const make = (rootView: ViewSpec) => {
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

  const host: Renderer.Host<NitroNode> = {
    elements: [NitroUi.name],
    controlled: new Set(["value"]),
    runsMounts: false,

    createElement(tag, props) {
      if (tag === TextInputHost.tag) return TextInputHost.attach(new NitroNode(tag, TextInputHost.createView(props)), requestLayout)
      if (tag === "view") return new NitroNode(tag, Application.createView())
      if (tag === "text") return new NitroNode(tag, new Label())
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
      if (node.tag === TextInputHost.tag && TextInputHost.setProp(node, name, value, prev)) dirty.add(view)
      else if (name === "layout") viewPropsSetters.layout?.(view, value as any, prev as any)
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
      const parentView = parent.view!
      const before = nativeRefAt(parent, index + 1)
      const parentLayout = getViewLayoutNode(parentView)
      const childLayout = getViewLayoutNode(node.view)
      if (before === undefined) {
        parentView.appendChild(node.view)
        nitroLayout.NLAppendChild(parentLayout, childLayout)
      } else {
        parentView.insertBefore(node.view, before.view!)
        nitroLayout.NLInsertBefore(parentLayout, childLayout, getViewLayoutNode(before.view!))
      }
    },
    remove: detach,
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
    },
    // After each render: let views apply batched props, then lay out.
    commit() {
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
