import type { Orientation } from './Orientation'
import type { OrientationLock } from './OrientationLock'

/** The interface's orientation and the lock in force, as Expo's `OrientationChangeEvent`. */
export interface OrientationState {
  /** Which way the interface is turned now. */
  orientation: Orientation
  /** The lock in force, `default` when unlocked. */
  lock: OrientationLock
}
