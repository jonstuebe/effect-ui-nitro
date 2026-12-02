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
import { Platform } from "nitro-ui-core"
import { ImageFactory, type ViewController } from "nitro-ui-renderer/hybrids"
import { attachNavigator, type ExtensionContext, NitroNode, registerElement } from "../NitroHost"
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
  /** An Android drawable resource name, used on Android with `sfSymbol`. */
  readonly androidResource: string | undefined
  readonly badge: string | undefined
}

interface TabsState {
  readonly tabs: NavigationTabs
  readonly subscription: ListenerSubscription
  attachedTo: ViewController | undefined
  /** Tells the enclosing screen this tab controller left it. */
  detach: (() => void) | undefined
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


// Android drawables by name, loaded once each.
const resourceImages = new Map<string, NavigationScreen["tabBarImage"]>()
const resourceImage = (name: string): NavigationScreen["tabBarImage"] => {
  let image = resourceImages.get(name)
  if (image === undefined) {
    image = ImageFactory.loadFromResources(name)
    resourceImages.set(name, image)
  }
  return image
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
    tabsStates.set(node, { tabs, subscription, attachedTo: undefined, detach: undefined })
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
    state.detach?.()
    state.attachedTo = undefined
    state.detach = undefined
    state.subscription.remove()
    liveTabs.delete(node)
  },
  commit(context) {
    for (const node of liveTabs) {
      const state = tabsStates.get(node)!
      if (state.attachedTo === undefined) {
        const parent = attachNavigator(node, context)
        if (parent !== undefined) {
          state.tabs.attachTo(parent.controller)
          state.attachedTo = parent.controller
          state.detach = parent.detach
        }
      }
      syncSelection(node)
    }
  }
})

registerElement(tabScreenTag, {
  controllerOf: (node) => screenStates.get(node)?.screen.viewController,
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
    // nitro-ui throws for SF Symbols on Android, which blanks the whole
    // screen. There the icon is the `android` drawable resource instead.
    if (Platform.OS === "ios") {
      screen.tabBarSFSymbol = options.sfSymbol
      screen.tabBarImage = options.image
    } else {
      screen.tabBarImage = options.androidResource !== undefined
        ? resourceImage(options.androidResource)
        : options.image
    }
    screen.tabBarBadge = options.badge
    // nitro-ui applies the icon in afterUpdate(), which our host only calls
    // at commit, after the screen is already in the tab controller. UIKit's
    // iOS 26 tab bar doesn't re-lay out an item whose icon arrives late: its
    // unselected label sat ~8pt low, cut off, with a stray copy under the
    // selection pill. Apply it now, before the item is built.
    screen.afterUpdate()
    return true
  },
  remove(node) {
    screenStates.get(node)?.subscription.remove()
  }
})
