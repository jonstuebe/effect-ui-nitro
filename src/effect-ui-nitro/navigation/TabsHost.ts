// Host handling for the bottom tab elements: what nitro-ui-navigation's
// createBottomTabNavigator.tsx, NativeTabsHost.ts, StackScreen.tsx and
// NativeScreenHost.ts do, minus React and React Navigation.
//
// - `navTabs` owns a NavigationTabs (a UITabBarController). It's attached
//   to the nearest enclosing screen's controller, or the window's root
//   controller, at the first commit after it's in the tree. Its native
//   `selectedIndex` follows the `selectedIndex` prop, and a tab bar tap is
//   reported as a `selectTab` event with the tapped index.
// - `navTabScreen` owns a NavigationScreen (a view controller per tab). Its
//   view is laid out to fill its controller, as StackScreen does.
import type { ListenerSubscription } from "nitro-ui-renderer"
import { viewPropsSetters } from "nitro-ui-renderer"
import type { ViewController } from "nitro-ui-renderer/hybrids"
import { type ExtensionContext, NitroNode, registerElement } from "../NitroHost"
import { makeScreen, makeTabs, type NavigationScreen, type NavigationTabs } from "./TabsNative"

export const tabsTag = "navTabs"
export const tabScreenTag = "navTabScreen"

/** The payload of a native tab bar tap. */
export interface SelectTabPayload {
  readonly index: number
}

/** What a `navTabScreen`'s `tabOptions` prop holds, already resolved for native. */
export interface NativeTabOptions {
  readonly title: string
  readonly sfSymbol: string | undefined
  readonly image: NavigationScreen["tabBarImage"]
  readonly badge: string | undefined
}

interface TabsState {
  readonly tabs: NavigationTabs
  readonly subscription: ListenerSubscription
  attachedTo: ViewController | undefined
}

interface ScreenState {
  readonly screen: NavigationScreen
  readonly subscription: ListenerSubscription
}

const tabsStates = new WeakMap<NitroNode, TabsState>()
const screenStates = new WeakMap<NitroNode, ScreenState>()
const liveTabs = new Set<NitroNode>()

const selectedIndexOf = (node: NitroNode): number => {
  const index = node.props.selectedIndex
  return typeof index === "number" ? index : 0
}

// Native follows the Model: put the model's index back whenever they differ.
const syncSelection = (node: NitroNode) => {
  const state = tabsStates.get(node)
  if (state === undefined) return
  const index = selectedIndexOf(node)
  if (state.tabs.selectedIndex !== index) state.tabs.selectedIndex = index
}

// The controller the tab bar controller belongs under: the nearest enclosing
// screen's, else the root's. `undefined` while the node isn't in the tree.
const enclosingController = (node: NitroNode, context: ExtensionContext): ViewController | undefined => {
  let current = node.parent
  while (current !== undefined) {
    const screen = screenStates.get(current)
    if (screen !== undefined) return screen.screen.viewController
    if (current.tag === "root") return context.rootController
    current = current.parent
  }
  return undefined
}

const fillController = (screen: NavigationScreen, prev?: unknown) => {
  const { width, height } = screen.viewController.view.getFrame()
  const layout = { position: "absolute", top: 0, left: 0, width, height } as const
  viewPropsSetters.layout?.(screen, layout, prev as typeof layout | undefined)
  return layout
}

registerElement(tabsTag, {
  create(tag) {
    const tabs = makeTabs()
    const node = new NitroNode(tag, tabs)
    const subscription = tabs.addOnTabSelectedListener((index) => {
      // UIKit already shows the tapped tab. Report it; the Model decides.
      const events = node.events
      const handler = events?.handlers.selectTab
      if (handler !== undefined) {
        const payload: SelectTabPayload = { index }
        events!.dispatch("selectTab", handler, payload)
      }
      // If update didn't follow the tap, the next render doesn't touch
      // selectedIndex, so put the Model's tab back once the message has run.
      setTimeout(() => syncSelection(node), 0)
    })
    viewPropsSetters.layout?.(tabs, { flex: 1 })
    tabsStates.set(node, { tabs, subscription, attachedTo: undefined })
    liveTabs.add(node)
    return node
  },
  setProp(node, name) {
    if (name !== "selectedIndex") return false
    syncSelection(node)
    return true
  },
  remove(node) {
    const state = tabsStates.get(node)
    if (state === undefined) return
    if (state.attachedTo !== undefined) state.tabs.removeFromParent()
    state.attachedTo = undefined
    state.subscription.remove()
    liveTabs.delete(node)
  },
  commit(context) {
    for (const node of liveTabs) {
      const state = tabsStates.get(node)!
      if (state.attachedTo === undefined) {
        const parent = enclosingController(node, context)
        if (parent !== undefined) {
          state.tabs.attachTo(parent)
          state.attachedTo = parent
        }
      }
      syncSelection(node)
    }
  }
})

registerElement(tabScreenTag, {
  create(tag, context) {
    const screen = makeScreen()
    const node = new NitroNode(tag, screen)
    let layout = fillController(screen)
    const subscription = screen.viewController.addOnSizeChangedListener(() => {
      layout = fillController(screen, layout)
      context.requestLayout()
    })
    screenStates.set(node, { screen, subscription })
    return node
  },
  setProp(node, name, value) {
    if (name !== "tabOptions") return false
    const screen = screenStates.get(node)!.screen
    const options = value as NativeTabOptions
    screen.title = options.title
    screen.tabBarSFSymbol = options.sfSymbol
    screen.tabBarImage = options.image
    screen.tabBarBadge = options.badge
    return true
  },
  remove(node) {
    screenStates.get(node)?.subscription.remove()
  }
})
