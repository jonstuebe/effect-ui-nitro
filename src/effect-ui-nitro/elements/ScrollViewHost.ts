// Host side of `h.scrollView`: nitro-ui's ScrollView (components/ScrollView.tsx),
// without React. A UIScrollView whose one native child is a ScrollViewContent
// that holds the element's children and sizes the scrollable area.
//
// nitro-ui reports no scroll offset, so the `scroll` event reads it each frame
// while a handler is set: UIScrollView moves its content by its offset, so
// offset = scroll view's window frame - content's window frame.
import type {} from "nitro-ui-layout"
import { getViewLayoutNode, viewPropsSetters, type ViewSpec } from "nitro-ui-renderer"
import { ScrollView, ScrollViewContent } from "nitro-ui-renderer/hybrids"
import { NitroNode, registerElement } from "../NitroHost"
import type * as NitroUi from "../NitroUi"
import { emit, isMounted } from "./Extension"
import type { Point, ScrollPayload, ScrollProps } from "./ScrollView"

interface State {
  readonly scroll: ScrollView
  readonly content: ScrollViewContent
  horizontal: boolean
  layout: NitroUi.Layout | undefined
  contentLayout: NitroUi.Layout | undefined
  scrollProps: ScrollProps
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
  state.content.afterUpdate()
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

registerElement("scrollView", {
  create(tag) {
    const scroll = new ScrollView()
    const content = new ScrollViewContent()
    scroll.appendChild(content)
    nitroLayout.NLAppendChild(getViewLayoutNode(scroll), getViewLayoutNode(content))
    const state: State = {
      scroll,
      content,
      horizontal: false,
      layout: undefined,
      contentLayout: undefined,
      scrollProps: {},
      appliedLayout: undefined,
      appliedContentLayout: undefined,
      polling: false
    }
    states.set(scroll, state)
    applyLayouts(state)
    return new NitroNode(tag, scroll)
  },
  setProp(node, name, value) {
    const state = stateOf(node)
    if (name === "layout") {
      state.layout = value as NitroUi.Layout | undefined
      applyLayouts(state)
      return true
    }
    if (name === "contentLayout") {
      state.contentLayout = value as NitroUi.Layout | undefined
      applyLayouts(state)
      return true
    }
    if (name === "scrollProps") {
      const next = (value ?? {}) as ScrollProps
      const prev = state.scrollProps
      state.scrollProps = next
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
})
