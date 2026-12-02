// Helpers shared by the scrollView and list element hosts.
import type { NitroNode } from "../NitroHost"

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
