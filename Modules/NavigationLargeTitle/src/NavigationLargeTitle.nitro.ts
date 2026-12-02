import { Android, iOS, type HybridObject } from 'nitro-core'
import type { ViewController } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/NavigationLargeTitle'

/**
 * Per-screen iOS large titles for nitro-ui-navigation's stack, which has no
 * large-title option of its own.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridNavigationLargeTitle' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridNavigationLargeTitle' } })
export declare class NavigationLargeTitle extends HybridObject {
  public constructor()
  /**
   * Shows `controller`'s title as a large title, or as a standard one, while
   * it's on top of a navigation stack. Does nothing on Android.
   */
  setLargeTitle(controller: ViewController, enabled: boolean): void
}
