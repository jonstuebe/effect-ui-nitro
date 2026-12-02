import type { NotificationContent } from './NotificationContent'
import type { NotificationTrigger } from './NotificationTrigger'

/** A notification to deliver, now or later. */
export interface NotificationRequest {
  /**
   * Names the notification, to cancel or replace it. Scheduling another with
   * the same identifier replaces it. Left out, the module makes a UUID.
   */
  identifier?: string
  content: NotificationContent
  /** Left out, the notification shows now. */
  trigger?: NotificationTrigger
  /** Android: the channel to post in; left out, the `default` channel. iOS ignores it. */
  channelId?: string
}
