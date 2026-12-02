// The two native hybrid objects the stack navigator drives, without
// nitro-ui-navigation's React files.
//
// nitro-ui-navigation declares `NavigationStack` and `NavigationScreen` in
// `src/specs/*.nitro.ts`, but its package `exports` only exposes the React
// entry point, so the classes can't be imported on their own. The runtime
// class is just `NitroModules.getHybridClass('navigation.<Name>')` (what the
// generated `nitrogen/generated/shared/javascript/*.cjs` does), and the types
// below copy the members of the two specs this host uses.
import { NitroModules } from "nitro-core"
import type { ListenerSubscription } from "nitro-ui-renderer"
import type { View, ViewController } from "nitro-ui-renderer/hybrids"
import type { ScreenPresentation } from "nitro-ui-navigation"

/** `specs/NavigationStack.nitro.ts`: a UINavigationController in a view. */
export interface NavigationStack extends View {
  /** Embeds the stack controller in its enclosing screen controller. */
  attachTo(parent: ViewController): void
  /** Removes the stack controller from its parent. */
  removeFromParent(): void
  /** Observes the number of screens removed by a completed native back action. */
  addOnPopListener(listener: (count: number) => void): ListenerSubscription
}

/** `specs/NavigationScreen.nitro.ts`: one screen's view controller. */
export interface NavigationScreen extends View {
  readonly viewController: ViewController
  headerShown: boolean
  presentation: ScreenPresentation
  title: string | undefined
  /** 0xRRGGBBAA, or undefined for the system color. */
  headerTintColor: number | undefined
  sharedElementId: string | undefined
  sheetAllowedDetents: Array<number> | undefined
  /** An index into `sheetAllowedDetents`, or -1 for the highest. */
  sheetInitialDetentIndex: number | undefined
  sheetGrabberVisible: boolean | undefined
  sheetCornerRadius: number | undefined
}

type HybridClass<T> = { readonly prototype: T & View; new(): T }

let stackClass: HybridClass<NavigationStack> | undefined
let screenClass: HybridClass<NavigationScreen> | undefined

export const makeStack = (): NavigationStack =>
  new (stackClass ??= NitroModules.getHybridClass<HybridClass<NavigationStack>>("navigation.NavigationStack"))()

export const makeScreen = (): NavigationScreen =>
  new (screenClass ??= NitroModules.getHybridClass<HybridClass<NavigationScreen>>("navigation.NavigationScreen"))()
