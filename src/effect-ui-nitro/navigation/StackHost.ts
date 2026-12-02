// Host handling for `NavStack` / `NavScreen`, registered with NitroHost's
// element registry. It ports what nitro-ui-navigation's React files do:
// createStackNavigator.tsx (attach the stack to the enclosing controller,
// report native pops), StackScreen.tsx (size the screen to its controller)
// and NativeScreenHost.ts (screen prop setters).
//
// One change from the React version: screen insertions and removals reach
// the native stack in `commit`, ordered so that only the last one changes
// the top screen. HybridNavigationStack calls `setViewControllers(animated:)`
// on every child change, so a render that removes one screen and adds
// another (replace) or removes several (pop to root) would start a second
// transition inside the first, and the first transition's `didShow` would
// then report a pop that never happened.
import type { ListenerSubscription } from "nitro-ui-renderer"
import { processColor, viewPropsSetters } from "nitro-ui-renderer"
import type { ViewController } from "nitro-ui-renderer/hybrids"
import { type ExtensionContext, NitroNode, registerElement } from "../NitroHost"
import * as LargeTitle from "./LargeTitle"
import * as Native from "./NativeNavigation"
import type { PopPayload, ScreenOptions } from "./StackElements"
import { tabScreenTag } from "./TabsHost"

export const stackTag = "navStack"
export const screenTag = "navStackScreen"

interface StackState {
  readonly stack: Native.NavigationStack
  readonly pops: ListenerSubscription
  attachedTo: ViewController | undefined
  /** The screens the native stack holds, bottom first. */
  readonly native: Array<NitroNode>
}

interface ScreenState {
  readonly screen: Native.NavigationScreen
  readonly subscriptions: ReadonlyArray<ListenerSubscription>
  options: ScreenOptions
  largeTitle: boolean | undefined
}

const stackStates = new Map<NitroNode, StackState>()
const screenStates = new Map<NitroNode, ScreenState>()

const inTree = (node: NitroNode): boolean => {
  for (let at: NitroNode | undefined = node; at !== undefined; at = at.parent) {
    if (at.tag === "root") return true
  }
  return false
}

// The controller a stack embeds in: its nearest screen's (a stack screen or
// a tab screen), or the window's. `undefined` while it isn't in the tree.
const enclosingController = (node: NitroNode, context: ExtensionContext): ViewController | undefined => {
  for (let at = node.parent; at !== undefined; at = at.parent) {
    const screen = screenStates.get(at)
    if (screen !== undefined) return screen.screen.viewController
    if (at.tag === tabScreenTag) return (at.view as unknown as Native.NavigationScreen).viewController
    if (at.tag === "root") return context.rootController
  }
  return undefined
}

// StackScreen.tsx: the screen fills its controller's view, which UIKit
// sizes. Its content stays clear of the bars by the safe area.
const sizeScreen = (screen: Native.NavigationScreen, prev: unknown) => {
  const view = screen.viewController.view
  const { width, height } = view.getFrame()
  const insets = view.safeAreaInsets
  const layout = {
    position: "absolute",
    top: 0,
    left: 0,
    width,
    height,
    paddingTop: insets.top,
    paddingBottom: insets.bottom,
    paddingLeft: insets.left,
    paddingRight: insets.right
  } as const
  viewPropsSetters.layout?.(screen, layout, prev as typeof layout | undefined)
  return layout
}

// Applies the stack's node children to the native stack. Removals and
// insertions below the current top come first: they don't change the top,
// so UIKit doesn't animate them. The one change of top comes last.
const reconcile = (state: StackState, wanted: ReadonlyArray<NitroNode>) => {
  const { stack, native } = state
  if (native.length === wanted.length && native.every((node, i) => node === wanted[i])) return
  const top = native[native.length - 1]
  const keepsTop = top !== undefined && wanted.includes(top)
  const remove = (node: NitroNode) => {
    stack.removeChild(node.view!)
    native.splice(native.indexOf(node), 1)
  }
  const insertBefore = (node: NitroNode, before: NitroNode | undefined) => {
    if (before === undefined) {
      stack.appendChild(node.view!)
      native.push(node)
    } else {
      stack.insertBefore(node.view!, before.view!)
      native.splice(native.indexOf(before), 0, node)
    }
  }
  for (const node of [...native]) {
    if (node !== top && !wanted.includes(node)) remove(node)
  }
  const pushes: Array<NitroNode> = []
  wanted.forEach((node, index) => {
    if (native.includes(node)) return
    const next = wanted.slice(index + 1).find((later) => native.includes(later))
    if (next !== undefined) insertBefore(node, next)
    else if (!keepsTop && top !== undefined) insertBefore(node, top)
    else pushes.push(node)
  })
  if (!keepsTop && top !== undefined) remove(top)
  // More than one push in a render animates each; the model normally pushes one.
  for (const node of pushes) insertBefore(node, undefined)
}

const disposeStack = (node: NitroNode) => {
  const state = stackStates.get(node)
  if (state === undefined) return
  stackStates.delete(node)
  state.pops.remove()
  if (state.attachedTo !== undefined) state.stack.removeFromParent()
}

const disposeScreen = (node: NitroNode) => {
  const state = screenStates.get(node)
  if (state === undefined) return
  screenStates.delete(node)
  for (const subscription of state.subscriptions) subscription.remove()
}

registerElement(stackTag, {
  managesChildren: true,
  create(tag) {
    const stack = Native.makeStack()
    const node = new NitroNode(tag, stack)
    const pops = stack.addOnPopListener((count) => {
      // Native already shows the screen below. Report it; the model follows.
      // Reads the handler at pop time, so a re-render's new handler wins.
      const events = node.events
      const handler = events?.handlers.pop
      if (handler !== undefined) {
        const payload: PopPayload = { count }
        events!.dispatch("pop", handler, payload)
      }
    })
    stackStates.set(node, { stack, pops, attachedTo: undefined, native: [] })
    return node
  },
  remove: disposeStack,
  commit(context) {
    for (const [node, state] of stackStates) {
      if (!inTree(node)) {
        // Removed with an ancestor, so `remove` didn't see it.
        if (state.attachedTo !== undefined) disposeStack(node)
        continue
      }
      reconcile(state, node.children)
      if (state.attachedTo === undefined) {
        const parent = enclosingController(node, context)
        if (parent !== undefined) {
          state.stack.attachTo(parent)
          state.attachedTo = parent
        }
      }
    }
    for (const [node, state] of screenStates) {
      if (!inTree(node)) {
        disposeScreen(node)
        continue
      }
      const largeTitle = state.options.largeTitle ?? false
      if (state.largeTitle !== largeTitle) {
        LargeTitle.apply(state.screen.viewController, largeTitle)
        state.largeTitle = largeTitle
      }
    }
  }
})

registerElement(screenTag, {
  create(tag, context) {
    const screen = Native.makeScreen()
    // createStackNavigator.tsx's defaults.
    screen.headerShown = true
    screen.presentation = "card"
    const node = new NitroNode(tag, screen)
    let layout = sizeScreen(screen, undefined)
    const resize = () => {
      layout = sizeScreen(screen, layout)
      context.requestLayout()
    }
    const subscriptions = [
      screen.viewController.addOnSizeChangedListener(resize),
      screen.viewController.addOnSafeAreaInsetsChangedListener(resize)
    ]
    screenStates.set(node, { screen, subscriptions, options: {}, largeTitle: undefined })
    return node
  },
  setProp(node, name, value) {
    const state = screenStates.get(node)
    if (state === undefined || name !== "options") return false
    const next = (value ?? {}) as ScreenOptions
    const old = state.options
    state.options = next
    const { screen } = state
    // NativeScreenHost.ts's setters, with createStackNavigator.tsx's defaults.
    if (next.title !== old.title) screen.title = next.title
    if (next.headerShown !== old.headerShown) screen.headerShown = next.headerShown ?? true
    if (next.presentation !== old.presentation) screen.presentation = next.presentation ?? "card"
    if (next.headerTintColor !== old.headerTintColor) {
      screen.headerTintColor = next.headerTintColor === undefined ? undefined : processColor(next.headerTintColor)
    }
    if (next.sharedElementId !== old.sharedElementId) screen.sharedElementId = next.sharedElementId
    if (next.sheetAllowedDetents !== old.sheetAllowedDetents) screen.sheetAllowedDetents = next.sheetAllowedDetents
    if (next.sheetInitialDetentIndex !== old.sheetInitialDetentIndex) {
      // Native code only takes numbers, so 'last' is sent as -1.
      screen.sheetInitialDetentIndex = next.sheetInitialDetentIndex === "last" ? -1 : next.sheetInitialDetentIndex
    }
    if (next.sheetGrabberVisible !== old.sheetGrabberVisible) screen.sheetGrabberVisible = next.sheetGrabberVisible
    if (next.sheetCornerRadius !== old.sheetCornerRadius) screen.sheetCornerRadius = next.sheetCornerRadius
    return true
  },
  remove: disposeScreen
})
