/**
 * When a scheduled notification fires: `seconds` from now, at a `date`, or
 * `daily` at an hour and minute. A request with no trigger shows now.
 */
export type TriggerType = 'seconds' | 'date' | 'daily'
