/**
 * An Android notification channel's importance, Android's
 * `NotificationManager.IMPORTANCE_*`: `min` and `low` are silent, `default`
 * makes a sound, `high` and `max` also show a heads-up banner.
 */
export type ChannelImportance = 'min' | 'low' | 'default' | 'high' | 'max'
