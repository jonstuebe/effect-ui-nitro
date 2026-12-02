import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/SplashScreen'

/**
 * What nitro-ui 0.3.0's `Window.showSplashScreen` / `hideSplashScreen` leave
 * out: the fade when the launch screen goes, and the launch storyboard's
 * name. Holding the splash itself stays with the Window. Modelled on
 * `expo-splash-screen`'s `setOptions({ fade, duration })`.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridSplashScreen' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridSplashScreen' } })
export declare class SplashScreen extends HybridObject {
  public constructor()

  /**
   * iOS: Info.plist's `UILaunchStoryboardName`, the name `Window.showSplashScreen`
   * takes, or "" when the app has no launch storyboard. Android: "" (the
   * launch theme draws the splash).
   */
  readonly launchStoryboardName: string

  /**
   * Fades the splash out over `duration` milliseconds when it is next hidden.
   * Call it just before `Window.hideSplashScreen()`, in the same turn.
   * iOS covers the window with a snapshot of the splash and fades that.
   * Android 12+ animates the system splash view it is handed on exit.
   * Returns false where it can't fade: Android before 12, or once the
   * system splash has already gone.
   */
  prepareFade(duration: number): boolean
}
