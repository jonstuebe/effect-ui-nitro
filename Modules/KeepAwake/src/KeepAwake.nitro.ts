import { Android, iOS, type HybridObject } from 'nitro-core'
import type { KeepAwakeState } from './types/KeepAwakeState'
import type { ListenerSubscription } from './types/ListenerSubscription'

export * from '#nitro/KeepAwake'

/**
 * Keeps the screen from dimming and locking: `UIApplication.isIdleTimerDisabled`
 * on iOS, `FLAG_KEEP_SCREEN_ON` on the Activity's window on Android. nitro-ui
 * 0.3.0 has no keep-awake API. Modelled on `expo-keep-awake`.
 *
 * Several tags can be active at once, and the screen stays awake while any is.
 * The state is per process, shared by every caller.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridKeepAwake' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridKeepAwake' } })
export declare class KeepAwake extends HybridObject {
  public constructor()

  /** Keeps the screen awake until `tag` is deactivated. Activating an active tag does nothing. */
  activate(tag: string): Promise<void>
  /**
   * Releases `tag`. The screen may sleep again once no tag is active.
   * Rejects when `tag` isn't active.
   */
  deactivate(tag: string): Promise<void>
  /** The active tags, and the platform's keep-awake flag read back. */
  getState(): Promise<KeepAwakeState>
  /** Calls `listener` with the new state whenever a tag is activated or released. */
  addChangeListener(listener: (state: KeepAwakeState) => void): ListenerSubscription
}
