/**
 * What a notification does when it arrives while the app is in the
 * foreground, as Expo's `NotificationBehavior`. Both platforms keep it
 * quiet by default (all false); the app still hears about it.
 */
export interface ForegroundPresentation {
  /** Show the banner (and keep it in Notification Center). */
  show: boolean
  /** Play its sound, when it has one. */
  sound: boolean
  /** iOS: apply its badge number. */
  badge: boolean
}
