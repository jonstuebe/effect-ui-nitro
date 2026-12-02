// Calendars and events, after expo-calendar's event API: EventKit on iOS
// (EKEventEditViewController for the system editor), CalendarContract on
// Android (the calendar app's screens through intents). nitro-ui 0.3.0 has
// none, so the native side is the app-local module in Modules/Calendar.
//
// One-shot actions are `Command.Service`s with typed errors; components map
// their results with `Command.match`, and NitroApp provides `layer`. "The
// calendar changed" is a Subscription, `onChange`. The same actions are plain
// Effects too (`getCalendars`, `createEvent`...), for use inside other Effects.
//
// Reminders (iOS's other EventKit entity) are a separate module.
import { Command, Subscription } from "@effect/ui"
import {
  Calendar as NativeCalendarModule,
  type CalendarListenerSubscription,
  type EventDetails as NativeEventDetails,
  type EventTarget as NativeEventTarget,
  type NativeCalendar,
  type NativeEvent,
  type RecurrenceRule as NativeRecurrenceRule
} from "app-calendar"
import { Effect, Layer, Queue, Schema, Stream } from "effect"
import { fromNative as permissionFromNative, PermissionResponse } from "./Permission"

// Shapes

/**
 * How much access to check or ask for. iOS 17 and later ask for `full`
 * access (read and write) or `write-only` (add events through the default
 * calendar, read nothing) separately. Android has no write-only access: both
 * levels ask for `READ_CALENDAR` and `WRITE_CALENDAR`.
 */
export const AccessLevel = Schema.Literals(["full", "write-only"])
export type AccessLevel = typeof AccessLevel.Type

/** A calendar on the device. */
export const Calendar = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  /** `#RRGGBB`. */
  color: Schema.String,
  /** The account it belongs to: iCloud, a Google account, a local account... */
  sourceName: Schema.String,
  /** `local`, `caldav`, `exchange`, `subscribed`, `birthdays`... on iOS; the account type (`local`, `com.google`) on Android. */
  sourceType: Schema.String,
  /** False for read-only calendars: subscriptions, birthdays, a shared calendar you can only see. */
  allowsModifications: Schema.Boolean,
  /** Where new events go: iOS's default calendar, Android's primary writable one. */
  isPrimary: Schema.Boolean
})
export type Calendar = typeof Calendar.Type

export const RecurrenceFrequency = Schema.Literals(["daily", "weekly", "monthly", "yearly"])
export type RecurrenceFrequency = typeof RecurrenceFrequency.Type

/**
 * How an event repeats: every `interval` days, weeks, months or years, until
 * `occurrences` or `endDate` (or forever). Expo's `daysOfTheWeek`,
 * `daysOfTheMonth` and the other BY-rules are left out; an event with them
 * reads back with only these fields.
 */
export const RecurrenceRule = Schema.Struct({
  frequency: RecurrenceFrequency,
  interval: Schema.optional(Schema.Number),
  occurrences: Schema.optional(Schema.Number),
  endDate: Schema.optional(Schema.Date)
})
export type RecurrenceRule = typeof RecurrenceRule.Type

/**
 * A reminder, in minutes from the event's start: `-15` is a quarter of an
 * hour before. Android's calendar can only remind before the start.
 */
export const Alarm = Schema.Struct({ relativeOffset: Schema.Number })
export type Alarm = typeof Alarm.Type

/**
 * An event, or one occurrence of a recurring event: occurrences share an
 * `id`, and their `startDate` tells them apart (pass it as
 * `instanceStartDate` to act on that occurrence alone).
 */
export const Event = Schema.Struct({
  id: Schema.String,
  calendarId: Schema.String,
  title: Schema.String,
  startDate: Schema.Date,
  endDate: Schema.Date,
  allDay: Schema.Boolean,
  location: Schema.optional(Schema.String),
  notes: Schema.optional(Schema.String),
  /** An IANA identifier. Unset for floating events, such as all-day ones on iOS. */
  timeZone: Schema.optional(Schema.String),
  recurrenceRule: Schema.optional(RecurrenceRule),
  alarms: Schema.Array(Alarm)
})
export type Event = typeof Event.Type

const detailsFields = {
  /** The calendar; the default one when a new event leaves it out. Android can't move an event to another calendar. */
  calendarId: Schema.optional(Schema.String),
  title: Schema.optional(Schema.String),
  startDate: Schema.optional(Schema.Date),
  endDate: Schema.optional(Schema.Date),
  allDay: Schema.optional(Schema.Boolean),
  location: Schema.optional(Schema.String),
  notes: Schema.optional(Schema.String),
  /** An IANA identifier; the device's zone when left out. */
  timeZone: Schema.optional(Schema.String),
  recurrenceRule: Schema.optional(RecurrenceRule),
  /** Replaces the event's alarms. */
  alarms: Schema.optional(Schema.Array(Alarm))
}
/** An event's fields to set. Left-out fields keep their value on update. */
export const EventDetails = Schema.Struct(detailsFields)
export type EventDetails = typeof EventDetails.Type

const newEventFields = { ...detailsFields, title: Schema.String, startDate: Schema.Date, endDate: Schema.Date }
/** A new event: a title, a start and an end at least. */
export const NewEvent = Schema.Struct(newEventFields)
export type NewEvent = typeof NewEvent.Type

const targetFields = {
  id: Schema.String,
  /** One occurrence of a recurring event, by its start. Without it, the whole series. */
  instanceStartDate: Schema.optional(Schema.Date)
}
/** Which event, or which occurrence of a recurring one. */
export const EventTarget = Schema.Struct(targetFields)
export type EventTarget = typeof EventTarget.Type

/**
 * How a system calendar screen closed. iOS reports `saved`, `canceled` or
 * `deleted` from the editor, and `done`, `responded` or `deleted` from the
 * event screen (`canceled` when it's swiped away). Android's calendar apps
 * report nothing, so every Android screen is `undetermined`.
 */
export const DialogAction = Schema.Literals(["saved", "canceled", "deleted", "done", "responded", "undetermined"])
export type DialogAction = typeof DialogAction.Type

export const DialogResult = Schema.Struct({
  action: DialogAction,
  /** The saved event, when iOS's editor saved one and can say which. */
  id: Schema.optional(Schema.String)
})
export type DialogResult = typeof DialogResult.Type

// Errors

/** The app lacks calendar access (or, on iOS, has write-only access and the action reads). */
export class CalendarPermissionDenied extends Schema.TaggedError<CalendarPermissionDenied>()("CalendarPermissionDenied", {
  message: Schema.String
}) {}

/** No calendar with that ID, or (for a new event) no calendar that takes events. */
export class CalendarNotFound extends Schema.TaggedError<CalendarNotFound>()("CalendarNotFound", {
  message: Schema.String
}) {}

/** No event with that ID, or no occurrence of it at `instanceStartDate`. */
export class EventNotFound extends Schema.TaggedError<EventNotFound>()("EventNotFound", {
  message: Schema.String
}) {}

/** The calendar, or the event's calendar, can't be changed: a subscription, birthdays, a shared calendar. */
export class CalendarReadOnly extends Schema.TaggedError<CalendarReadOnly>()("CalendarReadOnly", {
  message: Schema.String
}) {}

/** The dates don't make an event or a range: the end is before the start, one is missing, or the time zone is unknown. */
export class InvalidEventDates extends Schema.TaggedError<InvalidEventDates>()("InvalidEventDates", {
  message: Schema.String
}) {}

/** A system calendar screen is already open. Check `h.isRunning(...)` to avoid this. */
export class CalendarScreenOpen extends Schema.TaggedError<CalendarScreenOpen>()("CalendarScreenOpen", {
  message: Schema.String
}) {}

/** Android: no calendar app handles the screen asked for. */
export class CalendarUnavailable extends Schema.TaggedError<CalendarUnavailable>()("CalendarUnavailable", {
  message: Schema.String
}) {}

/** Anything else: a missing usage description, no screen to present on, the store refusing a save. */
export class CalendarFailed extends Schema.TaggedError<CalendarFailed>()("CalendarFailed", {
  message: Schema.String
}) {}

export const CalendarError = Schema.Union([
  CalendarPermissionDenied,
  CalendarNotFound,
  EventNotFound,
  CalendarReadOnly,
  InvalidEventDates,
  CalendarScreenOpen,
  CalendarUnavailable,
  CalendarFailed
])
export type CalendarError = typeof CalendarError.Type

// Native

let native: NativeCalendarModule | undefined
const getNative = () => (native ??= new NativeCalendarModule())

const codes = {
  PermissionDenied: CalendarPermissionDenied,
  CalendarNotFound,
  EventNotFound,
  ReadOnly: CalendarReadOnly,
  InvalidDates: InvalidEventDates,
  AlreadyPresenting: CalendarScreenOpen,
  Unavailable: CalendarUnavailable,
  Failed: CalendarFailed
} as const

/**
 * The native module starts each rejection with `[Code]`. Nitro puts the
 * method in front of it on iOS, and the exception's class name and stack
 * trace around it on Android, so look for it in the first line.
 */
const fromNative = (error: unknown): CalendarError => {
  const firstLine = (error instanceof Error ? error.message : String(error)).split("\n")[0]!
  const match = /\[(\w+)\]\s*(.*)$/.exec(firstLine)
  const make = match && codes[match[1] as keyof typeof codes]
  return make ? new make({ message: match[2]! }) : new CalendarFailed({ message: firstLine })
}

const call = <A>(run: (calendar: NativeCalendarModule) => Promise<A>): Effect.Effect<A, CalendarError> =>
  Effect.tryPromise({ try: () => run(getNative()), catch: fromNative })

const toCalendar = (calendar: NativeCalendar): Calendar => ({
  id: calendar.id,
  title: calendar.title,
  color: calendar.color,
  sourceName: calendar.sourceName,
  sourceType: calendar.sourceType,
  allowsModifications: calendar.allowsModifications,
  isPrimary: calendar.isPrimary
})

const toRule = (rule: NativeRecurrenceRule): RecurrenceRule => ({
  frequency: rule.frequency,
  ...(rule.interval !== undefined ? { interval: rule.interval } : {}),
  ...(rule.occurrences !== undefined ? { occurrences: rule.occurrences } : {}),
  ...(rule.endDate !== undefined ? { endDate: new Date(rule.endDate) } : {})
})

const toEvent = (event: NativeEvent): Event => ({
  id: event.id,
  calendarId: event.calendarId,
  title: event.title,
  startDate: new Date(event.startDate),
  endDate: new Date(event.endDate),
  allDay: event.allDay,
  ...(event.location !== undefined ? { location: event.location } : {}),
  ...(event.notes !== undefined ? { notes: event.notes } : {}),
  ...(event.timeZone !== undefined ? { timeZone: event.timeZone } : {}),
  ...(event.recurrenceRule !== undefined ? { recurrenceRule: toRule(event.recurrenceRule) } : {}),
  alarms: event.alarms.map(({ relativeOffset }) => ({ relativeOffset }))
})

const fromRule = (rule: RecurrenceRule): NativeRecurrenceRule => ({
  frequency: rule.frequency,
  ...(rule.interval !== undefined ? { interval: rule.interval } : {}),
  ...(rule.occurrences !== undefined ? { occurrences: rule.occurrences } : {}),
  ...(rule.endDate !== undefined ? { endDate: rule.endDate.getTime() } : {})
})

const fromDetails = (details: EventDetails): NativeEventDetails => ({
  ...(details.calendarId !== undefined ? { calendarId: details.calendarId } : {}),
  ...(details.title !== undefined ? { title: details.title } : {}),
  ...(details.startDate !== undefined ? { startDate: details.startDate.getTime() } : {}),
  ...(details.endDate !== undefined ? { endDate: details.endDate.getTime() } : {}),
  ...(details.allDay !== undefined ? { allDay: details.allDay } : {}),
  ...(details.location !== undefined ? { location: details.location } : {}),
  ...(details.notes !== undefined ? { notes: details.notes } : {}),
  ...(details.timeZone !== undefined ? { timeZone: details.timeZone } : {}),
  ...(details.recurrenceRule !== undefined ? { recurrenceRule: fromRule(details.recurrenceRule) } : {}),
  ...(details.alarms !== undefined ? { alarms: details.alarms.map(({ relativeOffset }) => ({ relativeOffset })) } : {})
})

const fromTarget = (target: EventTarget): NativeEventTarget => ({
  id: target.id,
  ...(target.instanceStartDate !== undefined ? { instanceStartDate: target.instanceStartDate.getTime() } : {})
})

// Effects

/** Calendar access at `level` (default `full`), without prompting. */
export const getPermissions = (level: AccessLevel = "full"): Effect.Effect<PermissionResponse, CalendarError> =>
  call((c) => c.getPermission(level)).pipe(
    Effect.map(({ status, canAskAgain }) => permissionFromNative(status, canAskAgain))
  )

/**
 * Asks for calendar access at `level` (default `full`): the system prompt
 * when it can show one, and the state after the answer. On iOS, asking for
 * `full` with write-only access offers to upgrade it.
 */
export const requestPermissions = (level: AccessLevel = "full"): Effect.Effect<PermissionResponse, CalendarError> =>
  call((c) => c.requestPermission(level)).pipe(
    Effect.map(({ status, canAskAgain }) => permissionFromNative(status, canAskAgain))
  )

/** Every calendar that takes events. Needs full access. */
export const getCalendars: Effect.Effect<ReadonlyArray<Calendar>, CalendarError> = call((c) => c.getCalendars()).pipe(
  Effect.map((calendars) => calendars.map(toCalendar))
)

/** The calendar new events go to. Works with write-only access on iOS. */
export const getDefaultCalendar: Effect.Effect<Calendar, CalendarError> = call((c) => c.getDefaultCalendar()).pipe(
  Effect.map(toCalendar)
)

/**
 * Creates a calendar for the app's own events: in the default calendar's
 * account on iOS (or a local one), in a local account on Android, which is
 * how a device with no calendar account gets one.
 */
export const createCalendar = (calendar: { readonly title: string; readonly color?: string }): Effect.Effect<Calendar, CalendarError> =>
  call((c) => c.createCalendar({ title: calendar.title, ...(calendar.color !== undefined ? { color: calendar.color } : {}) })).pipe(
    Effect.map(toCalendar)
  )

/** Deletes a calendar and its events. */
export const deleteCalendar = (id: string): Effect.Effect<void, CalendarError> => call((c) => c.deleteCalendar(id))

/**
 * The events and occurrences that overlap `startDate`…`endDate`, by start,
 * in every calendar or in `calendarIds`. iOS searches at most four years at a time.
 */
export const getEvents = (
  startDate: Date,
  endDate: Date,
  calendarIds: ReadonlyArray<string> = []
): Effect.Effect<ReadonlyArray<Event>, CalendarError> =>
  call((c) => c.getEvents(startDate.getTime(), endDate.getTime(), [...calendarIds])).pipe(
    Effect.map((events) => events.map(toEvent))
  )

/** One event, or one occurrence of it. */
export const getEvent = (target: EventTarget): Effect.Effect<Event, CalendarError> =>
  call((c) => c.getEvent(fromTarget(target))).pipe(Effect.map(toEvent))

/** Saves a new event and returns it. Works with write-only access on iOS, in the default calendar. */
export const createEvent = (event: NewEvent): Effect.Effect<Event, CalendarError> =>
  call((c) => c.createEvent(fromDetails(event))).pipe(Effect.map(toEvent))

/**
 * Changes an event's fields: the whole series, or with `instanceStartDate`
 * one occurrence (which then has an ID of its own on Android).
 */
export const updateEvent = (target: EventTarget, details: EventDetails): Effect.Effect<Event, CalendarError> =>
  call((c) => c.updateEvent(fromTarget(target), fromDetails(details))).pipe(Effect.map(toEvent))

/** Deletes an event: the whole series, or with `instanceStartDate` one occurrence. */
export const deleteEvent = (target: EventTarget): Effect.Effect<void, CalendarError> =>
  call((c) => c.deleteEvent(fromTarget(target)))

/**
 * The system "new event" screen, filled in with `details`, for the person to
 * edit and save. Needs no access on iOS 17 and later or on Android.
 */
export const createEventInCalendar = (details: EventDetails = {}): Effect.Effect<DialogResult, CalendarError> =>
  call((c) => c.createEventInCalendar(fromDetails(details))).pipe(Effect.map(toDialogResult))

/** The system editor for an event (on Android, the calendar app's event page when it has no editor). */
export const editEventInCalendar = (target: EventTarget): Effect.Effect<DialogResult, CalendarError> =>
  call((c) => c.editEventInCalendar(fromTarget(target))).pipe(Effect.map(toDialogResult))

/** The system screen showing an event. */
export const openEventInCalendar = (target: EventTarget): Effect.Effect<DialogResult, CalendarError> =>
  call((c) => c.openEventInCalendar(fromTarget(target))).pipe(Effect.map(toDialogResult))

const toDialogResult = ({ action, id }: { action: DialogAction; id?: string }): DialogResult =>
  id !== undefined ? { action, id } : { action }

// Commands

const levelArgs = { level: Schema.optional(AccessLevel) }

/** `getPermissions` as a Command. */
export class GetCalendarPermissions extends Command.Service<GetCalendarPermissions>()(
  "effect-ui-nitro/Calendar/GetCalendarPermissions",
  { args: levelArgs, success: PermissionResponse, error: CalendarError }
) {
  static readonly layer = this.toLayer(({ level }) => getPermissions(level))
}

/** `requestPermissions` as a Command. */
export class RequestCalendarPermissions extends Command.Service<RequestCalendarPermissions>()(
  "effect-ui-nitro/Calendar/RequestCalendarPermissions",
  { args: levelArgs, success: PermissionResponse, error: CalendarError }
) {
  static readonly layer = this.toLayer(({ level }) => requestPermissions(level))
}

/** `getCalendars` as a Command. */
export class GetCalendars extends Command.Service<GetCalendars>()("effect-ui-nitro/Calendar/GetCalendars", {
  success: Schema.Array(Calendar),
  error: CalendarError
}) {
  static readonly layer = this.toLayer(() => getCalendars)
}

/** `getDefaultCalendar` as a Command. */
export class GetDefaultCalendar extends Command.Service<GetDefaultCalendar>()("effect-ui-nitro/Calendar/GetDefaultCalendar", {
  success: Calendar,
  error: CalendarError
}) {
  static readonly layer = this.toLayer(() => getDefaultCalendar)
}

/** `createCalendar` as a Command. */
export class CreateCalendar extends Command.Service<CreateCalendar>()("effect-ui-nitro/Calendar/CreateCalendar", {
  args: { title: Schema.String, color: Schema.optional(Schema.String) },
  success: Calendar,
  error: CalendarError
}) {
  static readonly layer = this.toLayer((calendar) => createCalendar(calendar))
}

/** `deleteCalendar` as a Command. */
export class DeleteCalendar extends Command.Service<DeleteCalendar>()("effect-ui-nitro/Calendar/DeleteCalendar", {
  args: { id: Schema.String },
  success: Schema.Void,
  error: CalendarError
}) {
  static readonly layer = this.toLayer(({ id }) => deleteCalendar(id))
}

/** `getEvents` as a Command. */
export class GetEvents extends Command.Service<GetEvents>()("effect-ui-nitro/Calendar/GetEvents", {
  args: { startDate: Schema.Date, endDate: Schema.Date, calendarIds: Schema.optional(Schema.Array(Schema.String)) },
  success: Schema.Array(Event),
  error: CalendarError
}) {
  static readonly layer = this.toLayer(({ startDate, endDate, calendarIds }) => getEvents(startDate, endDate, calendarIds))
}

/** `getEvent` as a Command. */
export class GetEvent extends Command.Service<GetEvent>()("effect-ui-nitro/Calendar/GetEvent", {
  args: targetFields,
  success: Event,
  error: CalendarError
}) {
  static readonly layer = this.toLayer((target) => getEvent(target))
}

/** `createEvent` as a Command. */
export class CreateEvent extends Command.Service<CreateEvent>()("effect-ui-nitro/Calendar/CreateEvent", {
  args: newEventFields,
  success: Event,
  error: CalendarError
}) {
  static readonly layer = this.toLayer((event) => createEvent(event))
}

/** `updateEvent` as a Command: the target's fields and the fields to change, side by side. */
export class UpdateEvent extends Command.Service<UpdateEvent>()("effect-ui-nitro/Calendar/UpdateEvent", {
  args: { ...detailsFields, ...targetFields },
  success: Event,
  error: CalendarError
}) {
  static readonly layer = this.toLayer(({ id, instanceStartDate, ...details }) =>
    updateEvent(instanceStartDate !== undefined ? { id, instanceStartDate } : { id }, details)
  )
}

/** `deleteEvent` as a Command. */
export class DeleteEvent extends Command.Service<DeleteEvent>()("effect-ui-nitro/Calendar/DeleteEvent", {
  args: targetFields,
  success: Schema.Void,
  error: CalendarError
}) {
  static readonly layer = this.toLayer((target) => deleteEvent(target))
}

/** `createEventInCalendar` as a Command. One screen at a time: a second fails with `CalendarScreenOpen`. */
export class CreateEventInCalendar extends Command.Service<CreateEventInCalendar>()(
  "effect-ui-nitro/Calendar/CreateEventInCalendar",
  { args: detailsFields, success: DialogResult, error: CalendarError }
) {
  static readonly layer = this.toLayer((details) => createEventInCalendar(details))
}

/** `editEventInCalendar` as a Command. */
export class EditEventInCalendar extends Command.Service<EditEventInCalendar>()(
  "effect-ui-nitro/Calendar/EditEventInCalendar",
  { args: targetFields, success: DialogResult, error: CalendarError }
) {
  static readonly layer = this.toLayer((target) => editEventInCalendar(target))
}

/** `openEventInCalendar` as a Command. */
export class OpenEventInCalendar extends Command.Service<OpenEventInCalendar>()(
  "effect-ui-nitro/Calendar/OpenEventInCalendar",
  { args: targetFields, success: DialogResult, error: CalendarError }
) {
  static readonly layer = this.toLayer((target) => openEventInCalendar(target))
}

/** Every calendar Command, which NitroApp provides. */
export type Services =
  | GetCalendarPermissions
  | RequestCalendarPermissions
  | GetCalendars
  | GetDefaultCalendar
  | CreateCalendar
  | DeleteCalendar
  | GetEvents
  | GetEvent
  | CreateEvent
  | UpdateEvent
  | DeleteEvent
  | CreateEventInCalendar
  | EditEventInCalendar
  | OpenEventInCalendar

export const layer = Layer.mergeAll(
  GetCalendarPermissions.layer,
  RequestCalendarPermissions.layer,
  GetCalendars.layer,
  GetDefaultCalendar.layer,
  CreateCalendar.layer,
  DeleteCalendar.layer,
  GetEvents.layer,
  GetEvent.layer,
  CreateEvent.layer,
  UpdateEvent.layer,
  DeleteEvent.layer,
  CreateEventInCalendar.layer,
  EditEventInCalendar.layer,
  OpenEventInCalendar.layer
)

// Subscriptions

/**
 * Sends `handler()` when any calendar or event changes, in this app or
 * another: iOS's `EKEventStoreChanged`, an Android ContentObserver on the
 * calendar provider (one message per burst of changes). Re-read what you
 * show when it fires. Gate it on having access: on Android it can't start
 * without the permission, and then sends nothing.
 *
 * ```ts
 * subscriptions: ({ model }) => [model.granted && Calendar.onChange(() => Message.ChangedCalendar())]
 * ```
 */
export const onChange = <Msg>(handler: () => Msg): Subscription.Subscription<Msg> =>
  Subscription.make(
    "effect-ui-nitro/calendarChange",
    Stream.callback<void>((queue) =>
      Effect.acquireRelease(
        Effect.sync((): CalendarListenerSubscription | undefined => {
          try {
            return getNative().addChangeListener(() => Queue.offerUnsafe(queue, undefined))
          } catch {
            return undefined
          }
        }),
        (subscription) => Effect.sync(() => subscription?.remove())
      )
    ).pipe(Stream.map(handler))
  )
