// `h.scrollView`: nitro-ui's ScrollView (components/ScrollView.tsx), without
// React. A UIScrollView whose one native child is a ScrollViewContent that
// holds the element's children and sizes the scrollable area.
//
// nitro-ui reports no scroll offset, so the `scroll` event reads it each
// frame while a handler is set: UIScrollView moves its content by its
// offset, so offset = scroll view's window frame - content's window frame.
import { View } from "@effect/ui"
import { getViewLayoutNode, type ScrollViewProps, viewPropsSetters, type ViewSpec } from "nitro-ui-renderer"
import { ScrollView, ScrollViewContent } from "nitro-ui-renderer/hybrids"
import type { NitroNode } from "../NitroHost"
import type * as NitroUi from "../NitroUi"
import { type ElementExtension, emit, isMounted, vocabularyName } from "./Extension"

/** nitro-ui's ScrollView props, plus the axis to scroll along. */
export type ScrollProps =
  & Pick<
    ScrollViewProps,
    | "showsVerticalScrollIndicator"
    | "showsHorizontalScrollIndicator"
    | "contentInsetAdjustmentBehavior"
    | "isNestedScrollingEnabled"
  >
  & {
    /** Scrolls sideways: lays the content out in a row. Defaults to false. */
    readonly horizontal?: boolean
  }

export interface Point {
  readonly x: number
  readonly y: number
}
export interface Size {
  readonly width: number
  readonly height: number
}

/** What `scroll` reports, in points. */
export interface ScrollPayload {
  /** The scroll offset: how far the content has moved up and left. */
  readonly offset: Point
  /** The size of the content. */
  readonly contentSize: Size
  /** The size of the visible area. */
  readonly layoutSize: Size
}

export interface ScrollViewEvents extends NitroUi.Events {
  /** The offset changed, from a drag, a fling or a layout change. At most once per frame. */
  readonly scroll: ScrollPayload
}

type NoTextInput<Msg> =
  | View.Node<Msg, unknown>
  | View.Element<Msg, unknown>
  | View.Child<Msg, unknown>
  | View.Outlet
  | View.ElementBuilder<Msg, unknown, any, any>
  | false
  | null
  | undefined

export class ScrollViewElement<
  out Msg,
  out R = never,
  in out E = ScrollViewEvents,
  out Tag extends string = string
> extends View.ElementBuilder<Msg, R, E, NitroNode, Tag> {
  declare readonly "~With"?: ScrollViewElement<Msg, R | this["~Add"], E, Tag>

  /** The scroll view's own layout. `flex: 1` unless you say otherwise. */
  layout(layout: NitroUi.Layout): this {
    return this.prop("layout", layout)
  }

  style(style: NitroUi.Style): this {
    return this.prop("style", style)
  }

  /** Layout of the content that scrolls: padding, gap, alignment. */
  contentLayout(layout: NitroUi.Layout): this {
    return this.prop("contentLayout", layout)
  }

  scrollProps(props: ScrollProps): this {
    return this.prop("scrollProps", props)
  }

  children<This, const C extends ReadonlyArray<NoTextInput<Msg> | ReadonlyArray<NoTextInput<Msg>>>>(
    this: This,
    ...inputs: C
  ): View.WithRequirements<This, View.Requirements<C[number]>>
  children(...inputs: ReadonlyArray<View.Input<Msg, unknown>>): unknown {
    return View.withNoTextContent(this, inputs, vocabularyName)
  }
}

interface State {
  readonly scroll: ScrollView
  readonly content: ScrollViewContent
  horizontal: boolean
  layout: NitroUi.Layout | undefined
  contentLayout: NitroUi.Layout | undefined
  appliedLayout: NitroUi.Layout | undefined
  appliedContentLayout: NitroUi.Layout | undefined
  polling: boolean
}

const states = new WeakMap<ViewSpec, State>()
const stateOf = (node: NitroNode) => states.get(node.view!)!

// nitro-ui's ScrollView default: without flex the scroll view would be as
// big as its content, and couldn't scroll.
const applyLayouts = (state: State) => {
  const direction = state.horizontal ? "row" : "column"
  const layout: NitroUi.Layout = { flex: 1, overflow: "scroll", flexDirection: direction, ...state.layout }
  const contentLayout: NitroUi.Layout = { flexDirection: direction, ...state.contentLayout }
  viewPropsSetters.layout?.(state.scroll, layout, state.appliedLayout)
  viewPropsSetters.layout?.(state.content, contentLayout, state.appliedContentLayout)
  state.appliedLayout = layout
  state.appliedContentLayout = contentLayout
}

const scrollSetters: {
  [K in keyof ScrollProps]-?: (view: ScrollView, value: ScrollProps[K]) => void
} = {
  showsVerticalScrollIndicator: (view, v) => (view.showsVerticalScrollIndicator = v ?? true),
  showsHorizontalScrollIndicator: (view, v) => (view.showsHorizontalScrollIndicator = v ?? true),
  contentInsetAdjustmentBehavior: (view, v) => (view.contentInsetAdjustmentBehavior = v ?? "automatic"),
  isNestedScrollingEnabled: (view, v) => (view.isNestedScrollingEnabled = v),
  // Applied through the layouts.
  horizontal: () => {}
}

const sample = (state: State): ScrollPayload => {
  const frame = state.scroll.getFrameInWindow()
  const content = state.content.getFrameInWindow()
  return {
    offset: { x: frame.x - content.x, y: frame.y - content.y },
    contentSize: { width: content.width, height: content.height },
    layoutSize: { width: frame.width, height: frame.height }
  }
}

// Reads the offset each frame while the element has a `scroll` handler and
// is mounted. Stops once it was mounted and no longer is.
const poll = (node: NitroNode, state: State) => {
  state.polling = true
  let last: Point | undefined
  let wasMounted = false
  const frame = () => {
    if (node.events?.handlers.scroll === undefined) return void (state.polling = false)
    if (isMounted(node)) {
      wasMounted = true
      const payload = sample(state)
      const { x, y } = payload.offset
      if (last !== undefined && (last.x !== x || last.y !== y)) emit(node, "scroll", payload)
      last = payload.offset
    } else if (wasMounted) {
      return void (state.polling = false)
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

export const scrollViewExtension: ElementExtension = {
  create(props) {
    const scroll = new ScrollView()
    const content = new ScrollViewContent()
    scroll.appendChild(content)
    nitroLayout.NLAppendChild(getViewLayoutNode(scroll), getViewLayoutNode(content))
    const state: State = {
      scroll,
      content,
      horizontal: (props.scrollProps as ScrollProps | undefined)?.horizontal === true,
      layout: undefined,
      contentLayout: undefined,
      appliedLayout: undefined,
      appliedContentLayout: undefined,
      polling: false
    }
    states.set(scroll, state)
    applyLayouts(state)
    return scroll
  },
  setProp(node, name, value, previous) {
    const state = stateOf(node)
    if (name === "layout") {
      state.layout = value as NitroUi.Layout | undefined
      applyLayouts(state)
      return true
    }
    if (name === "contentLayout") {
      state.contentLayout = value as NitroUi.Layout | undefined
      applyLayouts(state)
      state.content.afterUpdate()
      return true
    }
    if (name === "scrollProps") {
      const next = (value ?? {}) as ScrollProps
      const prev = (previous ?? {}) as ScrollProps
      for (const key of new Set([...Object.keys(prev), ...Object.keys(next)])) {
        const k = key as keyof ScrollProps
        if (next[k] === prev[k]) continue
        ;(scrollSetters[k] as (view: ScrollView, value: unknown) => void)(state.scroll, next[k])
      }
      if ((next.horizontal === true) !== state.horizontal) {
        state.horizontal = next.horizontal === true
        applyLayouts(state)
      }
      return true
    }
    return false
  },
  childContainer: (node) => stateOf(node).content,
  setEvents(node, handlers) {
    const state = stateOf(node)
    if ("scroll" in handlers && !state.polling) poll(node, state)
  }
}
