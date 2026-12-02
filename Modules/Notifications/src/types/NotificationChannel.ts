import type { ChannelImportance } from './ChannelImportance'

/** An Android notification channel: a category the person can tune in Settings. */
export interface NotificationChannel {
  id: string
  /** Shown in the app's notification Settings. */
  name: string
  importance: ChannelImportance
  /** Shown under the name in Settings. */
  description?: string
}
