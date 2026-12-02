import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/StatusBar'

/**
 * The color of the status bar's content (clock, battery, signal), already
 * resolved from `auto` by the caller: `light` is light content for a dark
 * background, `dark` is dark content for a light one.
 */
export type StatusBarContent = 'light' | 'dark'

/** How the status bar shows and hides. iOS only; Android always uses its own. */
export type StatusBarAnimation = 'none' | 'fade' | 'slide'

/**
 * The app's one status bar appearance. Apps own a single window, so the
 * appearance is app-wide; the JavaScript side decides which screen's request
 * wins and sends the result here.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridStatusBar' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridStatusBar' } })
export declare class StatusBar extends HybridObject {
  public constructor()
  /**
   * Shows the status bar with `content`, or hides it. `animation` is the
   * transition to use for a change of `hidden`; style changes fade unless
   * it's `none`. Throws when there's no window (iOS) or Activity (Android).
   */
  apply(content: StatusBarContent, hidden: boolean, animation: StatusBarAnimation): void
  /** Gives the status bar back to the platform's default: shown, following the color scheme. */
  reset(animation: StatusBarAnimation): void
}
