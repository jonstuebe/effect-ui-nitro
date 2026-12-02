import type { PermissionStatus } from './PermissionStatus'

/**
 * A {@linkcode PermissionKind}'s state, as {@linkcode Permissions.getPermission}
 * and {@linkcode Permissions.requestPermission} report it. JavaScript adds
 * `granted` to make Expo's `PermissionResponse`.
 */
export interface NativePermissionResponse {
  /** Where the permission stands. */
  status: PermissionStatus
  /**
   * False once the system won't show the prompt again: a denial on iOS,
   * "don't ask again" (or a second denial) on Android.
   */
  canAskAgain: boolean
}
