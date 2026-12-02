// A typed navigation stack that lives in a component's model.
//
// The model is the source of truth: `push`, `pop`, `popToRoot` and
// `replace` return a new stack, and `Stack.view` renders one native screen
// per entry. When the user goes back natively (back button, edge swipe), the
// native stack has already moved; it reports how many screens it removed as
// the stack element's `pop` event, and the update applies the same `pop` to
// the model. Re-rendering then removes screens native has already removed,
// which it ignores, so nothing pops twice.
//
// ```ts
// const Route = UiSchema.TaggedEnum({ List: {}, Detail: { id: Schema.Number } })
// model: Schema.Struct({ stack: Stack.schema(Route) })
// init: () => ({ stack: Stack.make(Route.List()) })
// update: {
//   Opened: ($, { id }) => $.evolve({ stack: (s) => Stack.push(s, Route.Detail({ id })) }),
//   WentBack: ($, { count }) => $.evolve({ stack: (s) => Stack.pop(s, count) })
// }
// view: (h, model) => Stack.view(h, model.stack, {
//   onPop: (count) => Msg.WentBack({ count }),
//   screen: (s, route) => Route.match(route, { List: () => s.options({ title: "List" }).children(...), ... })
// })
// ```
import { Schema } from "effect"
import type * as NitroUi from "../NitroUi"
import { NavScreen, NavStack, type ScreenElement, type StackElement } from "./StackElements"

/** One screen in the stack: a route and an id that keeps its native screen. */
export interface Entry<R> {
  readonly id: number
  readonly route: R
}

/** The screens, root first. A stack always has its root. */
export interface Stack<R> {
  readonly entries: readonly [Entry<R>, ...Array<Entry<R>>]
  readonly nextId: number
}

/** The model Schema of a stack of `route`s, such as a `UiSchema.TaggedEnum`. */
export const schema = <S extends Schema.Top>(route: S) =>
  Schema.Struct({
    entries: Schema.NonEmptyArray(Schema.Struct({ id: Schema.Number, route })),
    nextId: Schema.Number
  })

/** A stack holding only `root`. */
export const make = <R>(root: R): Stack<R> => ({ entries: [{ id: 0, route: root }], nextId: 1 })

/** Pushes `route` on top. `route` must be one of the stack's routes. */
export const push = <R>(stack: Stack<R>, route: NoInfer<R>): Stack<R> => ({
  entries: [...stack.entries, { id: stack.nextId, route }],
  nextId: stack.nextId + 1
})

/**
 * Removes `count` screens (default 1) from the top, never the root. Also
 * what to do with a native `pop` event's count.
 */
export const pop = <R>(stack: Stack<R>, count: number = 1): Stack<R> => {
  const keep = Math.max(1, stack.entries.length - Math.max(0, Math.floor(count)))
  if (keep === stack.entries.length) return stack
  return { entries: stack.entries.slice(0, keep) as unknown as Stack<R>["entries"], nextId: stack.nextId }
}

/** Removes every screen above the root. */
export const popToRoot = <R>(stack: Stack<R>): Stack<R> => pop(stack, stack.entries.length - 1)

/** Replaces the top screen (the root, when it's alone) with a new `route`. */
export const replace = <R>(stack: Stack<R>, route: NoInfer<R>): Stack<R> => {
  const below = stack.entries.slice(0, -1)
  return {
    entries: [...below, { id: stack.nextId, route }] as unknown as Stack<R>["entries"],
    nextId: stack.nextId + 1
  }
}

/** The route on top. */
export const top = <R>(stack: Stack<R>): R => stack.entries[stack.entries.length - 1]!.route

/** The routes, root first. */
export const routes = <R>(stack: Stack<R>): ReadonlyArray<R> => stack.entries.map((entry) => entry.route)

export interface ViewOptions<R, Msg, RS = never> {
  /** The message for a native back (button or swipe) that removed `count` screens. */
  readonly onPop: (count: number) => Msg
  /** Draws one route's screen: set its options and children on `screen`. */
  readonly screen: (screen: ScreenElement<Msg>, route: R, entry: Entry<R>) => ScreenElement<Msg, RS>
}

/** Renders `stack` as a native stack, one keyed screen per entry. */
export const view = <R, Msg, RS = never>(
  h: NitroUi.H<Msg>,
  stack: Stack<R>,
  options: ViewOptions<R, Msg, RS>
): StackElement<Msg, RS> =>
  NavStack(h)
    .layout({ flex: 1 })
    .on("pop", ({ count }) => options.onPop(count))
    .children(
      ...stack.entries.map((entry) => options.screen(NavScreen(h).key(`screen-${entry.id}`), entry.route, entry))
    )
