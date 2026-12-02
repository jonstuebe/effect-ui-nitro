import type { NotificationContent } from './NotificationContent'

/** A notification as it was delivered. */
export interface DeliveredNotification {
  identifier: string
  content: NotificationContent
  /** When it was delivered, in milliseconds since 1970. */
  date: number
}
