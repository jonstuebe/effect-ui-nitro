// Host side of `h.list`: nitro-ui's recycling native List (components/List),
// without React. Native asks for a row when a cell comes on screen; the host
// puts that row's view in the cell's container and lays it out, as nitro-ui's
// List does with a React portal per cell.
//
// Effect UI renders a `listRow` element per item (keyed by the item's key),
// so the model, messages and diffing stay ordinary. Only the cells on screen
// hold a row: UIKit creates and recycles a screenful of cells, and rows off
// screen are not in the native view tree.
import { NitroModules } from "nitro-core"
import type {} from "nitro-ui-layout"
import {
  Application,
  type EdgeInsets,
  getViewLayoutNode,
  processColor,
  type ViewDefinitionMap,
  viewPropsSetters,
  type ViewSpec
} from "nitro-ui-renderer"
import { NitroNode, registerElement } from "../NitroHost"
import type * as NitroUi from "../NitroUi"
import { emit, isMounted } from "./Extension"
import type { EndReachedPayload, ListOptions } from "./List"

type ListView = ViewDefinitionMap["ListView"]["view"]
type ListItemDescriptor = Parameters<ListView["applySnapshot"]>[0][number]

interface Cell {
  readonly container: ViewSpec
  readonly row: NitroNode
}

interface State {
  readonly list: ListView
  readonly node: NitroNode
  options: ListOptions
  layout: NitroUi.Layout | undefined
  horizontalSet: boolean
  changed: boolean
  applying: boolean
  pendingApply: boolean
  wasMounted: boolean
  disposed: boolean
  /** The node and version of each key, so a new node for a key rebinds. */
  readonly versions: Map<string, { readonly node: NitroNode; readonly version: number }>
  /** Rows native may ask for: the applied snapshot's, plus one being applied. */
  lookup: Map<string, NitroNode>
  itemCount: number
  readonly cells: Map<number, Cell>
  readonly cellOfRow: Map<NitroNode, number>
  endReachedAt: number | undefined
  refreshOn: boolean
}

const states = new WeakMap<ViewSpec, State>()
const live = new Set<State>()
const stateOf = (node: NitroNode): State => states.get(node.view!)!

let ListViewClass: (new(queue: (apply: () => void) => void) => ListView) | undefined
const makeListView = (): ListView => {
  ListViewClass ??= NitroModules.getHybridClass<any>("renderer.ListView")
  return new ListViewClass!(queueMicrotask)
}

const defaultLayout = { flex: 1, overflow: "hidden" } as const

const layoutCell = (container: ViewSpec) => {
  const layoutNode = getViewLayoutNode(container)
  nitroLayout.NLSolve(layoutNode, Number.NaN, Number.NaN)
  nitroLayout.NLApplyLayout(layoutNode)
}

const unbind = (state: State, cellId: number) => {
  const cell = state.cells.get(cellId)
  if (cell === undefined) return
  cell.container.removeChild(cell.row.view!)
  nitroLayout.NLRemoveChild(getViewLayoutNode(cell.container), getViewLayoutNode(cell.row.view!))
  state.cells.delete(cellId)
  state.cellOfRow.delete(cell.row)
}

const bind = (state: State, cellId: number, container: ViewSpec, itemId: string, index: number) => {
  if (state.disposed) return
  const rowNode = state.lookup.get(itemId)
  if (rowNode === undefined) throw new Error(`Native List asked for a row outside its snapshot: ${itemId}`)
  if (state.cells.get(cellId)?.row !== rowNode) {
    unbind(state, cellId)
    const previousCell = state.cellOfRow.get(rowNode)
    if (previousCell !== undefined) unbind(state, previousCell)
    container.appendChild(rowNode.view!)
    nitroLayout.NLAppendChild(getViewLayoutNode(container), getViewLayoutNode(rowNode.view!))
    state.cells.set(cellId, { container, row: rowNode })
    state.cellOfRow.set(rowNode, cellId)
  }
  layoutCell(container)
  const threshold = state.options.endReachedThreshold ?? 0
  if (index >= state.itemCount - 1 - threshold && state.endReachedAt !== state.itemCount) {
    state.endReachedAt = state.itemCount
    emit(state.node, "endReached", { itemCount: state.itemCount } satisfies EndReachedPayload)
  }
}

const apply = (state: State) => {
  if (state.applying) {
    state.pendingApply = true
    return
  }
  if (!state.horizontalSet) {
    state.list.setHorizontal(false)
    state.horizontalSet = true
  }
  state.changed = false
  state.applying = true
  const descriptors: Array<ListItemDescriptor> = []
  const rows = new Map<string, NitroNode>()
  for (const child of state.node.children) {
    if (child.tag !== "listRow") continue
    const key = child.props.rowKey as string
    let entry = state.versions.get(key)
    if (entry === undefined || entry.node !== child) {
      entry = { node: child, version: (entry?.version ?? 0) + 1 }
      state.versions.set(key, entry)
    }
    rows.set(key, child)
    descriptors.push({ id: key, type: "row", version: entry.version })
  }
  for (const key of state.versions.keys()) if (!rows.has(key)) state.versions.delete(key)
  // UIKit can ask for outgoing rows while it applies the snapshot.
  for (const [key, rowNode] of rows) state.lookup.set(key, rowNode)
  state.itemCount = descriptors.length
  if (state.endReachedAt !== undefined && state.itemCount !== state.endReachedAt) state.endReachedAt = undefined
  state.list.applySnapshot(
    descriptors,
    false,
    (cellId, container, itemId, index) => bind(state, cellId, container, itemId, index),
    () => {
      state.lookup = rows
      state.applying = false
      if (state.pendingApply) {
        state.pendingApply = false
        apply(state)
      }
    }
  )
}

const dispose = (state: State) => {
  if (state.disposed) return
  state.disposed = true
  live.delete(state)
  state.list.clearRefreshControl()
  state.list.clearDataSource()
  for (const cellId of [...state.cells.keys()]) unbind(state, cellId)
}

const configureRefresh = (state: State) => {
  const wantsRefresh = state.node.events?.handlers.refresh !== undefined
  if (!wantsRefresh) {
    if (state.refreshOn) state.list.clearRefreshControl()
    state.refreshOn = false
    return
  }
  const { refreshing, refreshTintColor } = state.options
  const tint = refreshTintColor === undefined ? undefined : processColor(refreshTintColor)
  state.list.setRefreshControl(() => emit(state.node, "refresh", {}), refreshing === true, 0, tint)
  state.refreshOn = true
}

const listSetters: {
  [K in Exclude<keyof ListOptions, "horizontal" | "endReachedThreshold" | "refreshing" | "refreshTintColor">]-?: (
    list: ListView,
    value: ListOptions[K]
  ) => void
} = {
  estimatedItemSize(list, value) {
    if (value !== undefined && (!Number.isFinite(value) || value <= 0)) {
      throw new RangeError("h.list estimatedItemSize must be a positive, finite number.")
    }
    list.setEstimatedItemSize(value)
  },
  contentPadding(list, value) {
    const padding: EdgeInsets = {
      top: value?.top ?? 0,
      right: value?.right ?? 0,
      bottom: value?.bottom ?? 0,
      left: value?.left ?? 0
    }
    list.setContentPadding(padding)
  },
  showsVerticalScrollIndicator: (list, value) => (list.showsVerticalScrollIndicator = value ?? true),
  showsHorizontalScrollIndicator: (list, value) => (list.showsHorizontalScrollIndicator = value ?? true)
}

const sameInsets = (a: Partial<EdgeInsets> | undefined, b: Partial<EdgeInsets> | undefined) =>
  (a?.top ?? 0) === (b?.top ?? 0) && (a?.right ?? 0) === (b?.right ?? 0) &&
  (a?.bottom ?? 0) === (b?.bottom ?? 0) && (a?.left ?? 0) === (b?.left ?? 0)

// Runs after NitroHost's commit has applied every view's props
// (`afterUpdate`), so rows measure what they will show.
let flushQueued = false
const flush = () => {
  flushQueued = false
  for (const state of live) {
    if (!isMounted(state.node)) {
      if (state.wasMounted) dispose(state)
      continue
    }
    state.wasMounted = true
    if (state.changed) apply(state)
    // Rows may have changed size: lay out the ones on screen again.
    for (const cell of state.cells.values()) layoutCell(cell.container)
  }
}

registerElement("list", {
  create(tag) {
    const list = makeListView()
    viewPropsSetters.layout?.(list, defaultLayout, undefined)
    const node = new NitroNode(tag, list)
    const state: State = {
      list,
      node,
      options: {},
      layout: undefined,
      horizontalSet: false,
      changed: true,
      applying: false,
      pendingApply: false,
      wasMounted: false,
      disposed: false,
      versions: new Map(),
      lookup: new Map(),
      itemCount: 0,
      cells: new Map(),
      cellOfRow: new Map(),
      endReachedAt: undefined,
      refreshOn: false
    }
    states.set(list, state)
    live.add(state)
    return node
  },
  setProp(node, name, value) {
    const state = stateOf(node)
    if (name === "layout") {
      const next = value as NitroUi.Layout | undefined
      viewPropsSetters.layout?.(state.list, { ...defaultLayout, ...next }, { ...defaultLayout, ...state.layout })
      state.layout = next
      return true
    }
    if (name !== "listProps") return false
    const next = (value ?? {}) as ListOptions
    const prev = state.options
    state.options = next
    // Fixed once the first snapshot is applied, as in nitro-ui, where
    // changing it remounts the list: give the list a new key to switch.
    if (!state.horizontalSet) {
      state.list.setHorizontal(next.horizontal === true)
      state.horizontalSet = true
    }
    for (const key of Object.keys(listSetters) as Array<keyof typeof listSetters>) {
      if (key === "contentPadding" ? sameInsets(next[key], prev[key]) : next[key] === prev[key]) continue
      ;(listSetters[key] as (list: ListView, value: unknown) => void)(state.list, next[key])
    }
    if (state.refreshOn && (next.refreshing !== prev.refreshing || next.refreshTintColor !== prev.refreshTintColor)) {
      configureRefresh(state)
    }
    return true
  },
  adoptChild(parent) {
    stateOf(parent).changed = true
  },
  releaseChild(parent, child) {
    const state = stateOf(parent)
    state.changed = true
    const cellId = state.cellOfRow.get(child)
    if (cellId !== undefined) unbind(state, cellId)
  },
  setEvents(node, handlers) {
    const state = stateOf(node)
    if (("refresh" in handlers) !== state.refreshOn) configureRefresh(state)
  },
  remove(node) {
    dispose(stateOf(node))
  },
  commit() {
    if (flushQueued || live.size === 0) return
    flushQueued = true
    queueMicrotask(flush)
  }
})

/** The row wrapper: a plain container view the list moves between cells. */
registerElement("listRow", {
  create: (tag) => new NitroNode(tag, Application.createView())
})
