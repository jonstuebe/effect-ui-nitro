import type { TriggerType } from './TriggerType'

/** When to deliver a notification. Each `type` reads its own fields. */
export interface NotificationTrigger {
  type: TriggerType
  /** `seconds`: how long from now, more than 0. */
  seconds?: number
  /** `date`: when, in milliseconds since 1970, in the future. */
  date?: number
  /** `daily`: the hour, 0 to 23, in the device's time zone. */
  hour?: number
  /** `daily`: the minute, 0 to 59. */
  minute?: number
}
