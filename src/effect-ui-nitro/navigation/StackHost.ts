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
import { Platform } from "nitro-ui-core"
import type { ListenerSubscription } from "nitro-ui-renderer"
import { processColor, viewPropsSetters } from "nitro-ui-renderer"
import type { ViewController } from "nitro-ui-renderer/hybrids"
import { attachNavigator, type ExtensionContext, NitroNode, registerElement } from "../NitroHost"
import * as LargeTitle from "./LargeTitle"
import * as Native from "./NativeNavigation"
import * as Sheet from "./Sheet"
import type { PopPayload, ScreenOptions } from "./StackElements"

export const stackTag = "navStack"
export const screenTag = "navStackScreen"

interface StackState {
  readonly stack: Native.NavigationStack
  readonly pops: ListenerSubscription
  attachedTo: ViewController | undefined
  /** Tells the enclosing screen this stack left it. */
  detach: (() => void) | undefined
  /** The screens the native stack holds, bottom first. */
  readonly native: Array<NitroNode>
}

interface ScreenState {
  readonly screen: Native.NavigationScreen
  readonly subscriptions: ReadonlyArray<ListenerSubscription>
  options: ScreenOptions
  largeTitle: boolean | undefined
  /** How many navigators are attached to this screen's controller. */
  navigators: number
  /** Re-sizes the screen, e.g. after `navigators` changes. */
  readonly resize: () => void
  /** The sheet options nitro-ui-navigation doesn't have, while the screen uses them. */
  sheet: Sheet.Sheet | undefined
  /**
   * Counts changes nitro-ui-navigation re-applies its own sheet heights
   * for, after which the module's must be sent again.
   */
  revision: number
  /** The detent the sheet opens at. */
  initialDetent: number | "last" | undefined
}

const stackStates = new Map<NitroNode, StackState>()
const screenStates = new Map<NitroNode, ScreenState>()

const inTree = (node: NitroNode): boolean => {
  for (let at: NitroNode | undefined = node; at !== undefined; at = at.parent) {
    if (at.tag === "root") return true
  }
  return false
}


// StackScreen.tsx: the screen fills its controller's view, which UIKit
// sizes. Its content stays clear of the bars by the safe area, unless a
// navigator lives in it: a nested tab bar or stack lays itself out under
// the bars and home indicator, so insetting it too squeezes it (iOS) or
// leaves a gap below it (Android). With `contentUnderBars` (iOS) a scroll
// view's own content insets keep it clear of the bars, so padding the top
// and bottom too would count the safe area twice.
const noInsets = { top: 0, bottom: 0, left: 0, right: 0 }
const sizeScreen = (
  screen: Native.NavigationScreen,
  prev: unknown,
  hostsNavigator: boolean,
  underBars: boolean
) => {
  const view = screen.viewController.view
  const { width, height } = view.getFrame()
  const safeArea = view.safeAreaInsets
  const insets = hostsNavigator ? noInsets : underBars ? { ...safeArea, top: 0, bottom: 0 } : safeArea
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

const underBars = (options: ScreenOptions | undefined): boolean =>
  Platform.OS === "ios" && options?.contentUnderBars === true

const disposeStack = (node: NitroNode) => {
  const state = stackStates.get(node)
  if (state === undefined) return
  stackStates.delete(node)
  state.pops.remove()
  if (state.attachedTo !== undefined) state.stack.removeFromParent()
  state.detach?.()
}

const disposeScreen = (node: NitroNode) => {
  const state = screenStates.get(node)
  if (state === undefined) return
  screenStates.delete(node)
  for (const subscription of state.subscriptions) subscription.remove()
  if (state.sheet !== undefined) Sheet.dispose(state.sheet)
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
    stackStates.set(node, { stack, pops, attachedTo: undefined, detach: undefined, native: [] })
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
        const parent = attachNavigator(node, context)
        if (parent !== undefined) {
          state.stack.attachTo(parent.controller)
          state.attachedTo = parent.controller
          state.detach = parent.detach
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
  // After layout, so a fit-to-contents sheet can measure its content, and
  // after nitro-ui-navigation has applied its own sheet options in `afterUpdate`.
  afterLayout() {
    for (const [node, state] of screenStates) {
      if (!inTree(node)) continue
      if (!Sheet.usesModule(state.options, node)) {
        if (state.sheet !== undefined) Sheet.dispose(state.sheet)
        state.sheet = undefined
        continue
      }
      const sheet = state.sheet ??= Sheet.make(state.screen.viewController, node)
      const configuration = Sheet.configuration(state.options, node)
      const key = `${state.revision}:${JSON.stringify(configuration)}`
      if (key === sheet.sent) continue
      sheet.sent = key
      sheet.native.configure(configuration)
    }
  },
  controllerOf: (node) => screenStates.get(node)?.screen.viewController,
  navigatorAttached(node, attached) {
    const state = screenStates.get(node)
    if (state === undefined) return
    state.navigators += attached ? 1 : -1
    state.resize()
  },
  create(tag, context) {
    const screen = Native.makeScreen()
    // createStackNavigator.tsx's defaults.
    screen.headerShown = true
    screen.presentation = "card"
    const node = new NitroNode(tag, screen)
    let layout = sizeScreen(screen, undefined, false, false)
    const resize = () => {
      const state = screenStates.get(node)
      layout = sizeScreen(screen, layout, (state?.navigators ?? 0) > 0, underBars(state?.options))
      context.requestLayout()
    }
    const subscriptions = [
      screen.viewController.addOnSizeChangedListener(resize),
      screen.viewController.addOnSafeAreaInsetsChangedListener(resize)
    ]
    screenStates.set(node, {
      screen,
      subscriptions,
      options: {},
      largeTitle: undefined,
      navigators: 0,
      resize,
      sheet: undefined,
      revision: 0,
      initialDetent: undefined
    })
    return node
  },
  setProp(node, name, value) {
    const state = screenStates.get(node)
    if (state === undefined || name !== "options") return false
    const next = (value ?? {}) as ScreenOptions
    const old = state.options
    state.options = next
    const { screen } = state
    // nitro-ui-navigation re-applies its own sheet heights when one of these
    // changes, so the module's are sent again after.
    let reapplies = false
    // NativeScreenHost.ts's setters, with createStackNavigator.tsx's defaults.
    if (next.title !== old.title) {
      screen.title = next.title
      reapplies = true
    }
    if (next.headerShown !== old.headerShown) {
      screen.headerShown = next.headerShown ?? true
      reapplies = true
    }
    if (next.presentation !== old.presentation) screen.presentation = next.presentation ?? "card"
    if (next.headerTintColor !== old.headerTintColor) {
      screen.headerTintColor = next.headerTintColor === undefined ? undefined : processColor(next.headerTintColor)
    }
    if (next.background !== old.background) {
      // Arrives resolved for the current scheme; the host re-sends it on a scheme change.
      screen.setBackgroundColor(next.background === undefined ? undefined : processColor(next.background))
    }
    if (next.sharedElementId !== old.sharedElementId) screen.sharedElementId = next.sharedElementId
    if (underBars(next) !== underBars(old)) state.resize()
    // Compared by value: a view builds a new array each render.
    const detents = Sheet.libraryDetents(next.sheetAllowedDetents)
    if (!Sheet.sameDetents(detents, screen.sheetAllowedDetents)) {
      screen.sheetAllowedDetents = detents
      reapplies = true
    }
    // The selected detent opens the sheet unless an initial one is set. Only
    // its first value counts: later ones move the open sheet, through the module.
    state.initialDetent = next.sheetInitialDetentIndex ??
      (state.initialDetent === undefined ? next.sheetSelectedDetentIndex : state.initialDetent)
    // Native code only takes numbers, so 'last' is sent as -1.
    const initial = state.initialDetent === "last" ? -1 : state.initialDetent
    if (initial !== screen.sheetInitialDetentIndex) {
      screen.sheetInitialDetentIndex = initial
      reapplies = true
    }
    if (next.sheetGrabberVisible !== old.sheetGrabberVisible) {
      screen.sheetGrabberVisible = next.sheetGrabberVisible
      reapplies = true
    }
    if (next.sheetCornerRadius !== old.sheetCornerRadius) {
      screen.sheetCornerRadius = next.sheetCornerRadius
      reapplies = true
    }
    if (reapplies) state.revision++
    return true
  },
  remove: disposeScreen
})
