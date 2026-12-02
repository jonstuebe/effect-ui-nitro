// The permission shape every native capability shares, modelled on Expo's
// `PermissionResponse` (expo-modules-core). Each capability that needs a
// permission (camera, location, notifications, media library...) exposes its
// own `getPermissions` / `requestPermissions` returning this, so a component
// handles them all the same way.
import { Schema } from "effect"

/**
 * `undetermined`: never asked, so a request shows the system prompt.
 * `granted` / `denied`: the person answered (or a policy decided).
 * `limited`: granted with restrictions, such as iOS's limited photo library
 * or approximate location.
 */
export const PermissionStatus = Schema.Literals(["undetermined", "granted", "denied", "limited"])
export type PermissionStatus = typeof PermissionStatus.Type

export const PermissionResponse = Schema.Struct({
  status: PermissionStatus,
  /** True for `granted` and `limited`. */
  granted: Schema.Boolean,
  /**
   * False once the system won't show the prompt again (denied on iOS, or
   * "don't ask again" on Android): send the person to Settings instead.
   */
  canAskAgain: Schema.Boolean
})
export type PermissionResponse = typeof PermissionResponse.Type

/** The native modules report a status and whether they can ask again; this fills in `granted`. */
export const fromNative = (status: PermissionStatus, canAskAgain: boolean): PermissionResponse => ({
  status,
  granted: status === "granted" || status === "limited",
  canAskAgain
})
