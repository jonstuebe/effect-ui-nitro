// The native side of nitro-ui-navigation's bottom tabs, reached without its
// React entry point. `nitro-ui-navigation` only exports `.` (index.ts), which
// pulls in React Navigation, so its `specs/*.nitro.ts` can't be imported. The
// hybrid classes are registered natively under `navigation.*`, so we look
// them up from nitro-core and type them with the members their specs declare
// (specs/NavigationTabs.nitro.ts, specs/NavigationScreen.nitro.ts).
import { NitroModules } from "nitro-core"
import type { ListenerSubscription } from "nitro-ui-renderer"
import type { View, ViewController } from "nitro-ui-renderer/hybrids"
import type { TabBarImage } from "nitro-ui-navigation"

/** `specs/NavigationTabs.nitro.ts`: hosts a UITabBarController. */
export interface NavigationTabs extends View {
  /** Embeds the tab controller in its enclosing screen controller. */
  attachTo(parent: ViewController): void
  /** Removes the tab controller from its parent. */
  removeFromParent(): void
  /** The index of the selected tab. */
  selectedIndex: number
  /** Observes the index of a tab the user selects in the native tab bar. */
  addOnTabSelectedListener(listener: (index: number) => void): ListenerSubscription
}

/** `specs/NavigationScreen.nitro.ts`, the members a tab screen uses. */
export interface NavigationScreen extends View {
  /** The controller hosting this screen's children. */
  readonly viewController: ViewController
  /** The native tab bar title (the controller's title). */
  title: string | undefined
  /** The native tab bar image. */
  tabBarImage: TabBarImage | undefined
  /** The SF Symbol shown in the native tab bar on iOS, in place of `tabBarImage`. */
  tabBarSFSymbol: string | undefined
  /** Text shown in a badge on the native tab bar icon. */
  tabBarBadge: string | undefined
}

type HybridClass<T> = { new(): T; readonly prototype: T }

let tabsClass: HybridClass<NavigationTabs> | undefined
let screenClass: HybridClass<NavigationScreen> | undefined

export const makeTabs = (): NavigationTabs => {
  tabsClass ??= NitroModules.getHybridClass<HybridClass<NavigationTabs>>("navigation.NavigationTabs")
  return new tabsClass()
}

export const makeScreen = (): NavigationScreen => {
  screenClass ??= NitroModules.getHybridClass<HybridClass<NavigationScreen>>("navigation.NavigationScreen")
  return new screenClass()
}
