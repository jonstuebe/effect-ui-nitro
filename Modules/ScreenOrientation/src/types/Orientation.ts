/**
 * Which way the interface is turned: `UIWindowScene.effectiveGeometry.interfaceOrientation`
 * on iOS, the display's rotation on Android. As Expo's `Orientation`.
 *
 * `landscapeLeft` has the top of the interface on the right (the device turned
 * clockwise), `landscapeRight` on the left. `unknown` before the window is on screen.
 *
 * @see {@linkcode OrientationState.orientation}
 */
export type Orientation = 'unknown' | 'portraitUp' | 'portraitDown' | 'landscapeLeft' | 'landscapeRight'
