// Per-screen iOS large titles. nitro-ui-navigation's stack has no option for
// them, so the app-local `NavigationLargeTitle` module sets UIKit's
// `largeTitleDisplayMode` on the screen's controller.
import { NavigationLargeTitle } from "app-navigationlargetitle"
import type { ViewController } from "nitro-ui-renderer/hybrids"

let native: NavigationLargeTitle | undefined

export const apply = (controller: ViewController, enabled: boolean): void =>
  (native ??= new NavigationLargeTitle()).setLargeTitle(controller, enabled)
