import type { MotionPermissionStatus } from './MotionPermissionStatus'

/** The Motion & Fitness permission the iOS barometer needs. */
export interface MotionPermission {
  status: MotionPermissionStatus
  /** False once the system won't show the prompt again. */
  canAskAgain: boolean
}
