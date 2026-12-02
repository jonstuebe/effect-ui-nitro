/** What a notification shows, as Expo's `NotificationContentInput`, trimmed. */
export interface NotificationContent {
  /** The bold first line. */
  title: string
  /** The text below the title. */
  body?: string
  /**
   * App data carried with the notification and handed back when it arrives
   * or is tapped, as a JSON string. Not shown.
   */
  data?: string
  /** Plays the default sound. On Android 8+, a channel's importance also decides this. */
  sound: boolean
  /**
   * iOS: sets the app icon's badge to this number when it's delivered.
   * Android: the count a launcher that shows numbers may show for it.
   */
  badge?: number
}
