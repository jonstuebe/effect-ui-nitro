/**
 * A runtime permission {@linkcode Permissions} can check and request.
 *
 * - `camera`, `microphone`: capture.
 * - `media-library`: read the photo library (and, on iOS, change it).
 * - `media-library-write-only`: only add photos and videos. iOS asks separately;
 *   Android 10 and later need no permission for it.
 * - `location-foreground`: location while the app is in use.
 * - `location-background`: location at any time. Ask for `location-foreground` first.
 * - `notifications`: show notifications.
 * @see {@linkcode Permissions.getPermission}
 */
export type PermissionKind =
  | 'camera'
  | 'microphone'
  | 'media-library'
  | 'media-library-write-only'
  | 'location-foreground'
  | 'location-background'
  | 'notifications'
