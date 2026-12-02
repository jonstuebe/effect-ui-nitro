/**
 * Where a permission stands, as Expo's `PermissionStatus`. `limited` is
 * granted with restrictions: iOS's limited photo library, Android 14's
 * selected photos, approximate location, or iOS's provisional notifications.
 * @see {@linkcode NativePermissionResponse.status}
 */
export type PermissionStatus = 'undetermined' | 'granted' | 'denied' | 'limited'
