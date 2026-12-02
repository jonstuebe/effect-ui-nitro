/**
 * Which orientations the interface may turn to, as Expo's `OrientationLock`.
 * `default` is the app's own setting: the Info.plist's orientations on iOS,
 * `SCREEN_ORIENTATION_UNSPECIFIED` on Android.
 *
 * `other` (a lock set outside this module) and `unknown` can be read back but
 * not locked to.
 *
 * @see {@linkcode OrientationState.lock}
 */
export type OrientationLock =
  | 'default'
  | 'all'
  | 'portrait'
  | 'portraitUp'
  | 'portraitDown'
  | 'landscape'
  | 'landscapeLeft'
  | 'landscapeRight'
  | 'other'
  | 'unknown'
