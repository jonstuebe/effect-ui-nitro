import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/Reminders'

/** Where reminders access stands, as Expo's `PermissionStatus`. */
export type RemindersPermissionStatus = 'undetermined' | 'granted' | 'denied' | 'limited'

/** The access's state. JavaScript adds `granted` to make Expo's `PermissionResponse`. */
export interface RemindersPermissionResponse {
  status: RemindersPermissionStatus
  /** False once the system won't show the prompt again. */
  canAskAgain: boolean
}

/** A reminder list: an `EKCalendar` for reminders. */
export interface NativeReminderList {
  id: string
  title: string
  /** `#RRGGBB`. */
  color: string
  /** The account it belongs to: iCloud, Exchange, a local account... */
  sourceName: string
  /** `local`, `caldav`, `exchange` or `other`. */
  sourceType: string
  allowsModifications: boolean
  /** The list new reminders go to. */
  isDefault: boolean
}

export interface NewReminderList {
  title: string
  /** `#RRGGBB`. */
  color?: string
}

/** EventKit's priority, folded into its three levels. */
export type ReminderPriority = 'none' | 'high' | 'medium' | 'low'

/** An alarm: at `absoluteDate` (ms), or `relativeOffset` minutes from the due date. */
export interface ReminderAlarm {
  relativeOffset?: number
  absoluteDate?: number
}

export interface NativeReminder {
  id: string
  listId: string
  title: string
  notes?: string
  url?: string
  /** Milliseconds since 1970. */
  startDate?: number
  dueDate?: number
  /** The dates are days, without a time. */
  allDay: boolean
  completed: boolean
  completionDate?: number
  priority: ReminderPriority
  alarms: ReminderAlarm[]
  creationDate?: number
  lastModifiedDate?: number
}

/** The fields `clear` can empty on update. */
export type ReminderField = 'notes' | 'url' | 'startDate' | 'dueDate'

/** A reminder's fields to set. Unset fields keep their value on update; on create they take defaults. */
export interface ReminderDetails {
  /** On create: the list, or the default one. Moves the reminder on update. */
  listId?: string
  title?: string
  notes?: string
  url?: string
  startDate?: number
  dueDate?: number
  /** Store the dates as days. */
  allDay?: boolean
  completed?: boolean
  priority?: ReminderPriority
  /** Replaces the reminder's alarms. */
  alarms?: ReminderAlarm[]
  /** Fields to empty, on update. */
  clear?: ReminderField[]
}

export type ReminderStatus = 'incomplete' | 'completed' | 'all'

/**
 * Which reminders to fetch. The dates bound the due date of incomplete
 * reminders and the completion date of completed ones; `all` ignores them.
 */
export interface ReminderQuery {
  status: ReminderStatus
  /** Empty: every list. */
  listIds: string[]
  startDate?: number
  endDate?: number
}

/** Returned by {@linkcode Reminders.addChangeListener}: owns one listener. */
export interface RemindersListenerSubscription {
  remove: () => void
}

/**
 * Reminders, after the reminder half of expo-calendar: EventKit on iOS.
 * Android has no system reminders store or public API, so every Android
 * method rejects `[Unsupported]` and `isAvailable` is false.
 *
 * Rejections start with a code the TypeScript side maps to a typed error:
 * `[PermissionDenied]`, `[ListNotFound]`, `[ReminderNotFound]`,
 * `[ReadOnly]`, `[Invalid]`, `[Unsupported]` or `[Failed]`.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridReminders' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridReminders' } })
export declare class Reminders extends HybridObject {
  public constructor()

  /** Whether this platform has a reminders store at all. */
  isAvailable(): boolean

  getPermission(): Promise<RemindersPermissionResponse>
  /** Shows the system prompt when it can, and resolves with the state after the answer. */
  requestPermission(): Promise<RemindersPermissionResponse>

  getReminderLists(): Promise<NativeReminderList[]>
  /** Where new reminders go. Rejects `[ListNotFound]` when there's none. */
  getDefaultReminderList(): Promise<NativeReminderList>
  createReminderList(list: NewReminderList): Promise<NativeReminderList>
  deleteReminderList(id: string): Promise<void>

  getReminders(query: ReminderQuery): Promise<NativeReminder[]>
  getReminder(id: string): Promise<NativeReminder>
  /** Needs a `title`. */
  createReminder(details: ReminderDetails): Promise<NativeReminder>
  updateReminder(id: string, details: ReminderDetails): Promise<NativeReminder>
  deleteReminder(id: string): Promise<void>

  /** Calls `listener` when the store changes, in this app or another. */
  addChangeListener(listener: () => void): RemindersListenerSubscription
}
