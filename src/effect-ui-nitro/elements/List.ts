// `h.list`: nitro-ui's recycling native List (components/List), without
// React. Native asks for a row when a cell comes on screen; the host puts
// that row's view in the cell's container and lays it out, as nitro-ui's
// List does with a React portal per cell.
//
// Effect UI renders a row element per item (keyed by the item's key), so
// the model, messages and diffing stay ordinary. Only the cells on screen
// hold a row: UIKit creates and recycles a screenful of cells, and rows
// off screen are not in the native view tree.
import { View } from "@effect/ui"
import type {} from "nitro-ui-layout"
import {
  Application,
  type EdgeInsets,
  getViewLayoutNode,
  type ListProps,
  processColor,
  type ViewDefinitionMap,
  viewPropsSetters,
  type ViewSpec
} from "nitro-ui-renderer"
import { NitroModules } from "nitro-core"
import type { NitroNode } from "../NitroHost"
import type * as NitroUi from "../NitroUi"
import { type ElementExtension, emit, isMounted, vocabularyName } from "./Extension"

type ListView = ViewDefinitionMap["ListView"]["view"]
type ListItemDescriptor = Parameters<ListView["applySnapshot"]>[0][number]

/** nitro-ui's List props that aren't about data. */
export type ListOptions =
  & Pick<
    ListProps<unknown>,
    | "horizontal"
    | "estimatedItemSize"
    | "contentPadding"
    | "showsVerticalScrollIndicator"
    | "showsHorizontalScrollIndicator"
  >
  & {
    /**
     * Sends `endReached` once native binds a row this close to the end:
     * 0, the default, waits for the last row.
     */
    readonly endReachedThreshold?: number
    /** Shows the pull-to-refresh spinner. Needs a `refresh` handler. */
    readonly refreshing?: boolean
    /** Tint of the pull-to-refresh spinner. */
    readonly refreshTintColor?: NonNullable<ListProps<unknown>["refreshControl"]>["tintColor"]
  }

export interface EndReachedPayload {
  /** How many items the list had when its end came into view. */
  readonly itemCount: number
}

export interface RefreshPayload {}

export interface ListEvents extends NitroUi.Events {
  /** Native bound one of the last rows. Once per item count. */
  readonly endReached: EndReachedPayload
  /** The user pulled to refresh. Set `refreshing` until it's done. */
  readonly refresh: RefreshPayload
}

type RowContent<Msg> =
  | View.Node<Msg, unknown>
  | View.Element<Msg, unknown>
  | View.Child<Msg, unknown>
  | View.ElementBuilder<Msg, unknown, any, any>

/** The element wrapping each rendered item. Not on `h`: `items` makes them. */
export class ListRowElement<out Msg> extends View.ElementBuilder<Msg, never, NitroUi.Events, NitroNode, "listRow"> {
  children(...inputs: ReadonlyArray<View.Input<Msg, unknown>>): this {
    return View.withNoTextContent(this, inputs, vocabularyName)
  }
}

const row = new ListRowElement<any>("listRow")

export class ListElement<
  out Msg,
  out R = never,
  in out E = ListEvents,
  out Tag extends string = string
> extends View.ElementBuilder<Msg, R, E, NitroNode, Tag> {
  declare readonly "~With"?: ListElement<Msg, R | this["~Add"], E, Tag>

  /** The list's own layout. `flex: 1` unless you say otherwise. */
  layout(layout: NitroUi.Layout): this {
    return this.prop("layout", layout)
  }

  style(style: NitroUi.Style): this {
    return this.prop("style", style)
  }

  /** `horizontal` is read once, when the list is created: change its key to switch. */
  listProps(props: ListOptions): this {
    return this.prop("listProps", props)
  }

  /**
   * One row per item, in order. `key` names an item among the others and
   * must be unique; `render` draws it.
   */
  items<This, A, const C extends RowContent<Msg>>(
    this: This,
    items: ReadonlyArray<A>,
    options: {
      readonly key: (item: A, index: number) => string
      readonly render: (item: A, index: number) => C
    }
  ): View.WithRequirements<This, View.Requirements<C>>
  items<A>(
    items: ReadonlyArray<A>,
    options: {
      readonly key: (item: A, index: number) => string
      readonly render: (item: A, index: number) => RowContent<Msg>
    }
  ): unknown {
    const seen = new Set<string>()
    const rows = items.map((item, index) => {
      const key = options.key(item, index)
      if (seen.has(key)) throw new Error(`h.list: two items have the key "${key}"`)
      seen.add(key)
      return row.key(key).prop("rowKey", key).children(options.render(item, index))
    })
    return View.withNoTextContent(this, rows, vocabularyName)
  }
}

interface Cell {
  readonly container: ViewSpec
  readonly row: NitroNode
}

interface State {
  readonly list: ListView
  node: NitroNode | undefined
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

let ListViewClass: (new(queue: (apply: () => void) => void) => ListView) | undefined
const makeListView = (): ListView => {
  ListViewClass ??= NitroModules.getHybridClass<any>("renderer.ListView")
  return new ListViewClass!(queueMicrotask)
}

const stateOf = (node: NitroNode): State => {
  const state = states.get(node.view!)!
  state.node ??= node
  return state
}

const optionsOf = (node: NitroNode) => (node.props.listProps ?? {}) as ListOptions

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
  const node = state.node!
  const threshold = optionsOf(node).endReachedThreshold ?? 0
  if (index >= state.itemCount - 1 - threshold && state.endReachedAt !== state.itemCount) {
    state.endReachedAt = state.itemCount
    emit(node, "endReached", { itemCount: state.itemCount } satisfies EndReachedPayload)
  }
}

const apply = (state: State) => {
  if (state.applying) {
    state.pendingApply = true
    return
  }
  state.changed = false
  state.applying = true
  const descriptors: Array<ListItemDescriptor> = []
  const rows = new Map<string, NitroNode>()
  for (const child of state.node!.children) {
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
  state.disposed = true
  live.delete(state)
  state.list.clearRefreshControl()
  state.list.clearDataSource()
  for (const cellId of [...state.cells.keys()]) unbind(state, cellId)
}

const configureRefresh = (state: State) => {
  const node = state.node!
  const wantsRefresh = node.events?.handlers.refresh !== undefined
  if (!wantsRefresh) {
    if (state.refreshOn) state.list.clearRefreshControl()
    state.refreshOn = false
    return
  }
  const options = optionsOf(node)
  const tint = options.refreshTintColor === undefined ? undefined : processColor(options.refreshTintColor)
  state.list.setRefreshControl(() => emit(node, "refresh", {}), options.refreshing === true, 0, tint)
  state.refreshOn = true
}

const listSetters: {
  [K in Exclude<keyof ListOptions, "endReachedThreshold" | "refreshing" | "refreshTintColor">]-?: (
    list: ListView,
    value: ListOptions[K],
    previous: ListOptions[K]
  ) => void
} = {
  // Fixed at creation, as in nitro-ui, where changing it remounts the list.
  horizontal: () => {},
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

export const listExtension: ElementExtension = {
  create(props) {
    const list = makeListView()
    list.setHorizontal((props.listProps as ListOptions | undefined)?.horizontal === true)
    viewPropsSetters.layout?.(list, { flex: 1, overflow: "hidden" }, undefined)
    const state: State = {
      list,
      node: undefined,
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
    return list
  },
  setProp(node, name, value, previous) {
    const state = stateOf(node)
    if (name === "layout") {
      const layout = { flex: 1, overflow: "hidden", ...(value as NitroUi.Layout | undefined) } as const
      const prev = { flex: 1, overflow: "hidden", ...(previous as NitroUi.Layout | undefined) } as const
      viewPropsSetters.layout?.(state.list, layout, prev)
      return true
    }
    if (name !== "listProps") return false
    const next = (value ?? {}) as ListOptions
    const prev = (previous ?? {}) as ListOptions
    for (const key of Object.keys(listSetters) as Array<keyof typeof listSetters>) {
      if (key === "contentPadding" ? sameInsets(next[key], prev[key]) : next[key] === prev[key]) continue
      ;(listSetters[key] as (list: ListView, value: unknown, previous: unknown) => void)(state.list, next[key], prev[key])
    }
    if (next.refreshing !== prev.refreshing || next.refreshTintColor !== prev.refreshTintColor) {
      if (state.refreshOn) configureRefresh(state)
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
  commit() {
    for (const state of live) {
      if (state.node === undefined) continue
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
}

/** The row wrapper: a plain container view the list moves between cells. */
export const listRowExtension: ElementExtension = {
  create: () => Application.createView()
}
