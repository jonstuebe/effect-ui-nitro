/** Which tags are keeping the screen awake, and whether the platform says it is. */
export interface KeepAwakeState {
  /** The active tags, in the order they were activated. */
  tags: string[]
  /**
   * Read back from the platform: `UIApplication.isIdleTimerDisabled` on iOS,
   * `FLAG_KEEP_SCREEN_ON` on the Activity's window on Android.
   */
  activated: boolean
}
