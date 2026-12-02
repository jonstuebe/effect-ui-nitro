import { Android, iOS, type HybridObject } from 'nitro-core'
import type { ViewController } from 'nitro-ui-renderer/hybrids'
import type { SheetConfiguration } from './SheetConfiguration'

export * from '#nitro/NavigationSheet'

/**
 * The sheet options nitro-ui-navigation 0.3.0 doesn't expose, for one modal
 * stack screen: custom detents, the selected detent, dimming, scrolling,
 * dismissal, and events for drags and blocked dismissals.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridNavigationSheet' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridNavigationSheet' } })
export declare class NavigationSheet extends HybridObject {
  public constructor()
  /** Follows the sheet that presents `controller`, applying the configuration whenever it opens. */
  attach(controller: ViewController): void
  /** Applies `configuration` to the open sheet now, and to the sheet whenever it opens again. */
  configure(configuration: SheetConfiguration): void
  /** Stops following the sheet. */
  detach(): void
  /** Called with the detent index after the person drags the sheet to another detent. Replaces any earlier listener. */
  setOnDetentChange(listener: ((index: number) => void) | undefined): void
  /** Called when the person tries to close a sheet that isn't dismissible. Replaces any earlier listener. */
  setOnDismissAttempt(listener: (() => void) | undefined): void
}
