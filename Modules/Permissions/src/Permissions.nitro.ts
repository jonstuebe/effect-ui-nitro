import { Android, iOS, type HybridObject } from 'nitro-core'
import type { ListenerSubscription } from './types/ListenerSubscription'
import type { NativePermissionResponse } from './types/NativePermissionResponse'
import type { PermissionKind } from './types/PermissionKind'

export * from '#nitro/Permissions'

/**
 * Checks and requests runtime permissions, one {@linkcode PermissionKind} at
 * a time: the iOS frameworks' authorization APIs, and Android runtime
 * permissions through the Activity's result registry. nitro-ui 0.3.0 has no
 * permissions API. Modelled on Expo's `getPermissionsAsync` /
 * `requestPermissionsAsync` and react-native-permissions.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridPermissions' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridPermissions' } })
export declare class Permissions extends HybridObject {
  public constructor()

  /** The permission's current state, without prompting. */
  getPermission(kind: PermissionKind): Promise<NativePermissionResponse>
  /**
   * Shows the system prompt when it can, and resolves with the state after
   * the person answers (or at once, when the system won't prompt). Rejects
   * when another request is open, when no screen is showing, when the app
   * doesn't declare the permission, or for `location-background` before
   * `location-foreground` is granted.
   */
  requestPermission(kind: PermissionKind): Promise<NativePermissionResponse>
  /** Opens this app's page in the system Settings. */
  openSettings(): Promise<void>
  /**
   * Calls `listener` each time the app returns to the foreground, when a
   * permission may have changed in Settings.
   */
  addForegroundListener(listener: () => void): ListenerSubscription
}
