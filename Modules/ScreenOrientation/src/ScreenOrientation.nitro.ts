import { Android, iOS, type HybridObject } from 'nitro-core'
import type { ListenerSubscription } from './types/ListenerSubscription'
import type { OrientationLock } from './types/OrientationLock'
import type { OrientationState } from './types/OrientationState'

export * from '#nitro/ScreenOrientation'

/**
 * Reads, locks and watches the screen orientation. nitro-ui 0.3.0 has no
 * orientation API. Modelled on `expo-screen-orientation`.
 *
 * iOS: the lock is the mask the app's scene and app delegates return (their
 * hooks call `ScreenOrientationDelegate`), applied with
 * `setNeedsUpdateOfSupportedInterfaceOrientations` and
 * `UIWindowScene.requestGeometryUpdate`. Android: `Activity.requestedOrientation`.
 *
 * The lock is per process, shared by every caller.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridScreenOrientation' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridScreenOrientation' } })
export declare class ScreenOrientation extends HybridObject {
  public constructor()

  /** The current orientation and lock. */
  getState(): Promise<OrientationState>
  /**
   * Allows only the orientations of `lock`, and turns the screen to one of
   * them when the current one isn't. `default` unlocks. Rejects for `other`
   * and `unknown`, and for a lock {@linkcode supportsLock} says no to.
   */
  lock(lock: OrientationLock): Promise<void>
  /**
   * Whether `lock` can take effect here. iOS: it shares an orientation with
   * the Info.plist, and on an iPad that can multitask, it allows every
   * orientation there. Android: not on a large screen under Android 16, which
   * ignores orientation requests there.
   */
  supportsLock(lock: OrientationLock): Promise<boolean>
  /** Calls `listener` with the new state when the orientation or the lock changes. */
  addChangeListener(listener: (state: OrientationState) => void): ListenerSubscription
}
