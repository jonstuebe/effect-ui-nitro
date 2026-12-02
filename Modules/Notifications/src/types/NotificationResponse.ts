import type { DeliveredNotification } from './DeliveredNotification'

/** The person tapped a notification. */
export interface NotificationResponse {
  notification: DeliveredNotification
  /** `default`: they tapped the notification itself, which opened the app. */
  actionIdentifier: string
}
