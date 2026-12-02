import { Android, iOS, type HybridObject } from 'nitro-core'
import type { DeliveredNotification } from './types/DeliveredNotification'
import type { ForegroundPresentation } from './types/ForegroundPresentation'
import type { ListenerSubscription } from './types/ListenerSubscription'
import type { NotificationChannel } from './types/NotificationChannel'
import type { NotificationRequest } from './types/NotificationRequest'
import type { NotificationResponse } from './types/NotificationResponse'

export * from '#nitro/Notifications'

/**
 * Local notifications: `UNUserNotificationCenter` on iOS; on Android,
 * `NotificationManager` posts and `AlarmManager` schedules, with the
 * requests kept in SharedPreferences so they can be listed and survive a
 * reboot. nitro-ui 0.3.0 has none. Modelled on expo-notifications. The
 * permission is the Permissions module's `notifications` kind.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridNotifications' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridNotifications' } })
export declare class Notifications extends HybridObject {
  public constructor()

  /**
   * Shows the notification now, or schedules it for its trigger, and
   * resolves with its identifier. Rejects a trigger that would never fire
   * (a past date, an hour out of range) and, on Android, a channel that
   * doesn't exist.
   */
  scheduleNotification(request: NotificationRequest): Promise<string>
  /** Cancels a scheduled notification. Unknown identifiers are ignored. */
  cancelScheduledNotification(identifier: string): Promise<void>
  /** Cancels every scheduled notification. */
  cancelAllScheduledNotifications(): Promise<void>
  /** The notifications waiting for their trigger, daily ones included. */
  getAllScheduledNotifications(): Promise<NotificationRequest[]>
  /** Removes this app's delivered notifications from the notification tray. */
  dismissAllNotifications(): Promise<void>

  /** What a notification does when it arrives while the app is in the foreground. */
  setForegroundPresentation(presentation: ForegroundPresentation): void
  /**
   * Calls `listener` for each notification delivered while the app runs:
   * in the foreground on iOS, with the process alive on Android.
   */
  addReceivedListener(listener: (notification: DeliveredNotification) => void): ListenerSubscription
  /** Calls `listener` each time the person taps one of this app's notifications. */
  addResponseListener(listener: (response: NotificationResponse) => void): ListenerSubscription
  /**
   * The last notification the person tapped, including the one that
   * launched the app, or undefined when there's none.
   */
  getLastNotificationResponse(): Promise<NotificationResponse | undefined>

  /** iOS: the app icon's badge number. Android has none and rejects. */
  getBadgeCount(): Promise<number>
  /** iOS: sets the app icon's badge number; 0 clears it. Android has none and rejects. */
  setBadgeCount(count: number): Promise<void>

  /** Android: creates or updates a channel. iOS has no channels, so it does nothing there. */
  setNotificationChannel(channel: NotificationChannel): Promise<void>
  /** Android: deletes a channel. Does nothing on iOS. */
  deleteNotificationChannel(id: string): Promise<void>
  /** Android: this app's channels. Empty on iOS. */
  getNotificationChannels(): Promise<NotificationChannel[]>
}
