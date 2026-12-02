// The hook NitroHost calls for elements that need more than a plain view:
// one entry per tag, in `extensions.ts`. NitroHost does the shared work
// (the node tree, layout and style props, presses, layout after a commit)
// and asks the extension only about what differs.
import type { Renderer } from "@effect/ui"
import type { ViewSpec } from "nitro-ui-renderer"
import type { NitroNode } from "../NitroHost"

export interface ElementExtension {
  /** Builds the element's native view. `props` are the first render's props. */
  readonly create: (props: Readonly<Record<string, unknown>>) => ViewSpec
  /**
   * Applies a prop. Returns true when it handled it; NitroHost then skips
   * its own `layout`/`style` handling. `node.props[name]` already holds `value`.
   */
  readonly setProp?: (node: NitroNode, name: string, value: unknown, previous: unknown) => boolean
  /** The native view this element's children go in, when it isn't `node.view`. */
  readonly childContainer?: (node: NitroNode) => ViewSpec
  /**
   * Takes a child that owns a view instead of attaching it natively. NitroHost
   * has already put it in `parent.children`.
   */
  readonly adoptChild?: (parent: NitroNode, child: NitroNode) => void
  /** Releases a child `adoptChild` took. It's already out of `parent.children`. */
  readonly releaseChild?: (parent: NitroNode, child: NitroNode) => void
  /** Called after NitroHost stored the element's handlers in `node.events`. */
  readonly setEvents?: (node: NitroNode, handlers: Renderer.Events["handlers"]) => void
  /** Called once per commit, after the root layout. */
  readonly commit?: () => void
}

/** Whether `node` is in a mounted tree: its ancestors reach the root node. */
export const isMounted = (node: NitroNode): boolean => {
  let current: NitroNode | undefined = node
  while (current.parent !== undefined) current = current.parent
  return current.tag === "root"
}

/** Dispatches `event` with `payload` through the element's current handler. */
export const emit = (node: NitroNode, event: string, payload: unknown): void => {
  const events = node.events
  const handler = events?.handlers[event]
  if (handler !== undefined) events!.dispatch(event, handler, payload)
}

/** For `View.withNoTextContent`'s error message, without importing NitroUi. */
export const vocabularyName = { name: "nitro", textParents: ["text"] } as const
