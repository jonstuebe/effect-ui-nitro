// Reminders, after the reminder half of expo-calendar: EventKit's EKReminder
// on iOS, in reminder lists (EKCalendars for reminders). nitro-ui 0.3.0 has
// none, so the native side is the app-local module in Modules/Reminders. It
// keeps its own event store and shares no native code with Modules/Calendar.
//
// Android has no system reminders store or public API (Expo's reminders are
// iOS-only too): there `isAvailable` is false and everything else fails with
// `RemindersUnsupported`.
//
// One-shot actions are `Command.Service`s with typed errors; NitroApp
// provides `layer`. "Reminders changed" is a Subscription, `onChange`. The
// same actions are plain Effects too (`getReminders`, `createReminder`...).
import { Command, Subscription } from "@effect/ui"
import {
  type NativeReminder,
  type NativeReminderList,
  type ReminderDetails as NativeReminderDetails,
  type ReminderField,
  Reminders as NativeRemindersModule,
  type RemindersListenerSubscription
} from "app-reminders"
import { Effect, Layer, Queue, Schema, Stream } from "effect"
import { fromNative as permissionFromNative, PermissionResponse } from "./Permission"

// Shapes

/** A reminder list, which EventKit and Expo call a calendar for reminders. */
export const ReminderList = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  /** `#RRGGBB`. */
  color: Schema.String,
  /** The account it belongs to: iCloud, Exchange, a local account... */
  sourceName: Schema.String,
  /** `local`, `caldav`, `exchange` or `other`. */
  sourceType: Schema.String,
  allowsModifications: Schema.Boolean,
  /** The list new reminders go to. */
  isDefault: Schema.Boolean
})
export type ReminderList = typeof ReminderList.Type

/**
 * EventKit's 0–9 priority, folded into the Reminders app's levels: 1–4 read
 * as `high`, 5 as `medium`, 6–9 as `low`; writing stores 1, 5 or 9.
 */
export const Priority = Schema.Literals(["none", "high", "medium", "low"])
export type Priority = typeof Priority.Type

/**
 * An alarm: at `absoluteDate`, or `relativeOffset` minutes from the due
 * date (`-15` is a quarter of an hour before). Location alarms are left out.
 */
export const Alarm = Schema.Struct({
  relativeOffset: Schema.optional(Schema.Number),
  absoluteDate: Schema.optional(Schema.Date)
})
export type Alarm = typeof Alarm.Type

export const Reminder = Schema.Struct({
  id: Schema.String,
  listId: Schema.String,
  title: Schema.String,
  notes: Schema.optional(Schema.String),
  url: Schema.optional(Schema.String),
  startDate: Schema.optional(Schema.Date),
  dueDate: Schema.optional(Schema.Date),
  /** The dates are days, without a time. */
  allDay: Schema.Boolean,
  completed: Schema.Boolean,
  /** When it was completed. */
  completionDate: Schema.optional(Schema.Date),
  priority: Priority,
  alarms: Schema.Array(Alarm),
  creationDate: Schema.optional(Schema.Date),
  lastModifiedDate: Schema.optional(Schema.Date)
})
export type Reminder = typeof Reminder.Type

const detailsFields = {
  /** The list; the default one when a new reminder leaves it out. Moves the reminder on update. */
  listId: Schema.optional(Schema.String),
  title: Schema.optional(Schema.String),
  /** `null` (or `""`) empties it. */
  notes: Schema.optional(Schema.NullOr(Schema.String)),
  /** `null` (or `""`) empties it. */
  url: Schema.optional(Schema.NullOr(Schema.String)),
  /** `null` empties it. */
  startDate: Schema.optional(Schema.NullOr(Schema.Date)),
  /** `null` empties it. */
  dueDate: Schema.optional(Schema.NullOr(Schema.Date)),
  /** Store the dates as days, without a time. */
  allDay: Schema.optional(Schema.Boolean),
  /** Completing sets `completionDate` to now; un-completing clears it. */
  completed: Schema.optional(Schema.Boolean),
  priority: Schema.optional(Priority),
  /** Replaces the reminder's alarms. */
  alarms: Schema.optional(Schema.Array(Alarm))
}
/** A reminder's fields to set. Left-out fields keep their value on update. */
export const ReminderDetails = Schema.Struct(detailsFields)
export type ReminderDetails = typeof ReminderDetails.Type

const newReminderFields = { ...detailsFields, title: Schema.String }
/** A new reminder: a title at least. */
export const NewReminder = Schema.Struct(newReminderFields)
export type NewReminder = typeof NewReminder.Type

/** Which reminders: `incomplete`, `completed`, or `all` (as Expo's `ReminderStatus`, with `all` for its `null`). */
export const ReminderStatus = Schema.Literals(["incomplete", "completed", "all"])
export type ReminderStatus = typeof ReminderStatus.Type

const queryFields = {
  status: Schema.optional(ReminderStatus),
  /** Only these lists; every list when left out. */
  listIds: Schema.optional(Schema.Array(Schema.String)),
  /** Bounds the due date of incomplete reminders and the completion date of completed ones. `all` ignores the dates. */
  startDate: Schema.optional(Schema.Date),
  endDate: Schema.optional(Schema.Date)
}
/** A reminders search. Incomplete ones come by due date, undated last; completed ones newest first. */
export const ReminderQuery = Schema.Struct(queryFields)
export type ReminderQuery = typeof ReminderQuery.Type

// Errors

/** The app lacks reminders access. */
export class RemindersPermissionDenied extends Schema.TaggedError<RemindersPermissionDenied>()("RemindersPermissionDenied", {
  message: Schema.String
}) {}

/** No reminder list with that ID, or (for a new reminder) no default list. */
export class ReminderListNotFound extends Schema.TaggedError<ReminderListNotFound>()("ReminderListNotFound", {
  message: Schema.String
}) {}

/** No reminder with that ID. */
export class ReminderNotFound extends Schema.TaggedError<ReminderNotFound>()("ReminderNotFound", {
  message: Schema.String
}) {}

/** The list, or the reminder's list, can't be changed: a shared or managed list. */
export class ReminderListReadOnly extends Schema.TaggedError<ReminderListReadOnly>()("ReminderListReadOnly", {
  message: Schema.String
}) {}

/** The fields don't make a reminder: no title, a start after the due date, a URL or color that doesn't parse. */
export class InvalidReminder extends Schema.TaggedError<InvalidReminder>()("InvalidReminder", {
  message: Schema.String
}) {}

/** This platform has no reminders store: every call on Android. */
export class RemindersUnsupported extends Schema.TaggedError<RemindersUnsupported>()("RemindersUnsupported", {
  message: Schema.String
}) {}

/** Anything else: a missing usage description, the store refusing a save. */
export class RemindersFailed extends Schema.TaggedError<RemindersFailed>()("RemindersFailed", {
  message: Schema.String
}) {}

export const RemindersError = Schema.Union([
  RemindersPermissionDenied,
  ReminderListNotFound,
  ReminderNotFound,
  ReminderListReadOnly,
  InvalidReminder,
  RemindersUnsupported,
  RemindersFailed
])
export type RemindersError = typeof RemindersError.Type

// Native

let native: NativeRemindersModule | undefined
const getNative = () => (native ??= new NativeRemindersModule())

const codes = {
  PermissionDenied: RemindersPermissionDenied,
  ListNotFound: ReminderListNotFound,
  ReminderNotFound,
  ReadOnly: ReminderListReadOnly,
  Invalid: InvalidReminder,
  Unsupported: RemindersUnsupported,
  Failed: RemindersFailed
} as const

/**
 * The native module starts each rejection with `[Code]`. Nitro puts the
 * method in front of it on iOS, and the exception's class name and stack
 * trace around it on Android, so look for it in the first line.
 */
const fromNative = (error: unknown): RemindersError => {
  const firstLine = (error instanceof Error ? error.message : String(error)).split("\n")[0]!
  const match = /\[(\w+)\]\s*(.*)$/.exec(firstLine)
  const make = match && codes[match[1] as keyof typeof codes]
  return make ? new make({ message: match[2]! }) : new RemindersFailed({ message: firstLine })
}

const call = <A>(run: (reminders: NativeRemindersModule) => Promise<A>): Effect.Effect<A, RemindersError> =>
  Effect.tryPromise({ try: () => run(getNative()), catch: fromNative })

const toList = (list: NativeReminderList): ReminderList => ({
  id: list.id,
  title: list.title,
  color: list.color,
  sourceName: list.sourceName,
  sourceType: list.sourceType,
  allowsModifications: list.allowsModifications,
  isDefault: list.isDefault
})

const toReminder = (reminder: NativeReminder): Reminder => ({
  id: reminder.id,
  listId: reminder.listId,
  title: reminder.title,
  ...(reminder.notes !== undefined ? { notes: reminder.notes } : {}),
  ...(reminder.url !== undefined ? { url: reminder.url } : {}),
  ...(reminder.startDate !== undefined ? { startDate: new Date(reminder.startDate) } : {}),
  ...(reminder.dueDate !== undefined ? { dueDate: new Date(reminder.dueDate) } : {}),
  allDay: reminder.allDay,
  completed: reminder.completed,
  ...(reminder.completionDate !== undefined ? { completionDate: new Date(reminder.completionDate) } : {}),
  priority: reminder.priority,
  alarms: reminder.alarms.map((alarm) => ({
    ...(alarm.relativeOffset !== undefined ? { relativeOffset: alarm.relativeOffset } : {}),
    ...(alarm.absoluteDate !== undefined ? { absoluteDate: new Date(alarm.absoluteDate) } : {})
  })),
  ...(reminder.creationDate !== undefined ? { creationDate: new Date(reminder.creationDate) } : {}),
  ...(reminder.lastModifiedDate !== undefined ? { lastModifiedDate: new Date(reminder.lastModifiedDate) } : {})
})

const fromDetails = (details: ReminderDetails): NativeReminderDetails => {
  // `null` asks native to empty the field; `undefined` leaves it alone.
  const clear: Array<ReminderField> = []
  if (details.notes === null) clear.push("notes")
  if (details.url === null) clear.push("url")
  if (details.startDate === null) clear.push("startDate")
  if (details.dueDate === null) clear.push("dueDate")
  return {
    ...(details.listId !== undefined ? { listId: details.listId } : {}),
    ...(details.title !== undefined ? { title: details.title } : {}),
    ...(typeof details.notes === "string" ? { notes: details.notes } : {}),
    ...(typeof details.url === "string" ? { url: details.url } : {}),
    ...(details.startDate instanceof Date ? { startDate: details.startDate.getTime() } : {}),
    ...(details.dueDate instanceof Date ? { dueDate: details.dueDate.getTime() } : {}),
    ...(details.allDay !== undefined ? { allDay: details.allDay } : {}),
    ...(details.completed !== undefined ? { completed: details.completed } : {}),
    ...(details.priority !== undefined ? { priority: details.priority } : {}),
    ...(details.alarms !== undefined
      ? {
        alarms: details.alarms.map((alarm) => ({
          ...(alarm.relativeOffset !== undefined ? { relativeOffset: alarm.relativeOffset } : {}),
          ...(alarm.absoluteDate !== undefined ? { absoluteDate: alarm.absoluteDate.getTime() } : {})
        }))
      }
      : {}),
    ...(clear.length > 0 ? { clear } : {})
  }
}

// Effects

/** False on Android, which has no reminders store: every other call there fails with `RemindersUnsupported`. */
export const isAvailable: Effect.Effect<boolean> = Effect.sync(() => {
  try {
    return getNative().isAvailable()
  } catch {
    return false
  }
})

/** Reminders access, without prompting. */
export const getPermissions: Effect.Effect<PermissionResponse, RemindersError> = call((r) => r.getPermission()).pipe(
  Effect.map(({ status, canAskAgain }) => permissionFromNative(status, canAskAgain))
)

/** Asks for reminders access (full access on iOS 17+): the system prompt when it can show one, and the state after. */
export const requestPermissions: Effect.Effect<PermissionResponse, RemindersError> = call((r) => r.requestPermission())
  .pipe(Effect.map(({ status, canAskAgain }) => permissionFromNative(status, canAskAgain)))

/** Every reminder list, as Expo's `getCalendarsAsync(EntityTypes.REMINDER)`. */
export const getReminderLists: Effect.Effect<ReadonlyArray<ReminderList>, RemindersError> = call((r) =>
  r.getReminderLists()
).pipe(Effect.map((lists) => lists.map(toList)))

/** The list new reminders go to. */
export const getDefaultReminderList: Effect.Effect<ReminderList, RemindersError> = call((r) =>
  r.getDefaultReminderList()
).pipe(Effect.map(toList))

/** Creates a reminder list in the default list's account (or a local or CalDAV one). */
export const createReminderList = (
  list: { readonly title: string; readonly color?: string }
): Effect.Effect<ReminderList, RemindersError> =>
  call((r) => r.createReminderList({ title: list.title, ...(list.color !== undefined ? { color: list.color } : {}) }))
    .pipe(Effect.map(toList))

/** Deletes a reminder list and its reminders. */
export const deleteReminderList = (id: string): Effect.Effect<void, RemindersError> =>
  call((r) => r.deleteReminderList(id))

/** Reminders matching `query`: incomplete ones in every list by default. */
export const getReminders = (query: ReminderQuery = {}): Effect.Effect<ReadonlyArray<Reminder>, RemindersError> =>
  call((r) =>
    r.getReminders({
      status: query.status ?? "incomplete",
      listIds: [...(query.listIds ?? [])],
      ...(query.startDate !== undefined ? { startDate: query.startDate.getTime() } : {}),
      ...(query.endDate !== undefined ? { endDate: query.endDate.getTime() } : {})
    })
  ).pipe(Effect.map((reminders) => reminders.map(toReminder)))

export const getReminder = (id: string): Effect.Effect<Reminder, RemindersError> =>
  call((r) => r.getReminder(id)).pipe(Effect.map(toReminder))

/** Saves a new reminder, in the default list unless `listId` says otherwise, and returns it. */
export const createReminder = (reminder: NewReminder): Effect.Effect<Reminder, RemindersError> =>
  call((r) => r.createReminder(fromDetails(reminder))).pipe(Effect.map(toReminder))

/** Changes a reminder's fields; `{ completed: true }` completes it. */
export const updateReminder = (id: string, details: ReminderDetails): Effect.Effect<Reminder, RemindersError> =>
  call((r) => r.updateReminder(id, fromDetails(details))).pipe(Effect.map(toReminder))

export const deleteReminder = (id: string): Effect.Effect<void, RemindersError> => call((r) => r.deleteReminder(id))

// Commands

/** `isAvailable` as a Command. */
export class IsRemindersAvailable extends Command.Service<IsRemindersAvailable>()(
  "effect-ui-nitro/Reminders/IsRemindersAvailable",
  { success: Schema.Boolean }
) {
  static readonly layer = this.toLayer(() => isAvailable)
}

/** `getPermissions` as a Command. */
export class GetRemindersPermissions extends Command.Service<GetRemindersPermissions>()(
  "effect-ui-nitro/Reminders/GetRemindersPermissions",
  { success: PermissionResponse, error: RemindersError }
) {
  static readonly layer = this.toLayer(() => getPermissions)
}

/** `requestPermissions` as a Command. */
export class RequestRemindersPermissions extends Command.Service<RequestRemindersPermissions>()(
  "effect-ui-nitro/Reminders/RequestRemindersPermissions",
  { success: PermissionResponse, error: RemindersError }
) {
  static readonly layer = this.toLayer(() => requestPermissions)
}

/** `getReminderLists` as a Command. */
export class GetReminderLists extends Command.Service<GetReminderLists>()("effect-ui-nitro/Reminders/GetReminderLists", {
  success: Schema.Array(ReminderList),
  error: RemindersError
}) {
  static readonly layer = this.toLayer(() => getReminderLists)
}

/** `getDefaultReminderList` as a Command. */
export class GetDefaultReminderList extends Command.Service<GetDefaultReminderList>()(
  "effect-ui-nitro/Reminders/GetDefaultReminderList",
  { success: ReminderList, error: RemindersError }
) {
  static readonly layer = this.toLayer(() => getDefaultReminderList)
}

/** `createReminderList` as a Command. */
export class CreateReminderList extends Command.Service<CreateReminderList>()(
  "effect-ui-nitro/Reminders/CreateReminderList",
  { args: { title: Schema.String, color: Schema.optional(Schema.String) }, success: ReminderList, error: RemindersError }
) {
  static readonly layer = this.toLayer((list) => createReminderList(list))
}

/** `deleteReminderList` as a Command. */
export class DeleteReminderList extends Command.Service<DeleteReminderList>()(
  "effect-ui-nitro/Reminders/DeleteReminderList",
  { args: { id: Schema.String }, success: Schema.Void, error: RemindersError }
) {
  static readonly layer = this.toLayer(({ id }) => deleteReminderList(id))
}

/** `getReminders` as a Command. */
export class GetReminders extends Command.Service<GetReminders>()("effect-ui-nitro/Reminders/GetReminders", {
  args: queryFields,
  success: Schema.Array(Reminder),
  error: RemindersError
}) {
  static readonly layer = this.toLayer((query) => getReminders(query))
}

/** `getReminder` as a Command. */
export class GetReminder extends Command.Service<GetReminder>()("effect-ui-nitro/Reminders/GetReminder", {
  args: { id: Schema.String },
  success: Reminder,
  error: RemindersError
}) {
  static readonly layer = this.toLayer(({ id }) => getReminder(id))
}

/** `createReminder` as a Command. */
export class CreateReminder extends Command.Service<CreateReminder>()("effect-ui-nitro/Reminders/CreateReminder", {
  args: newReminderFields,
  success: Reminder,
  error: RemindersError
}) {
  static readonly layer = this.toLayer((reminder) => createReminder(reminder))
}

/** `updateReminder` as a Command: the reminder's `id` and the fields to change, side by side. */
export class UpdateReminder extends Command.Service<UpdateReminder>()("effect-ui-nitro/Reminders/UpdateReminder", {
  args: { ...detailsFields, id: Schema.String },
  success: Reminder,
  error: RemindersError
}) {
  static readonly layer = this.toLayer(({ id, ...details }) => updateReminder(id, details))
}

/** `deleteReminder` as a Command. */
export class DeleteReminder extends Command.Service<DeleteReminder>()("effect-ui-nitro/Reminders/DeleteReminder", {
  args: { id: Schema.String },
  success: Schema.Void,
  error: RemindersError
}) {
  static readonly layer = this.toLayer(({ id }) => deleteReminder(id))
}

/** Every reminders Command, which NitroApp provides. */
export type Services =
  | IsRemindersAvailable
  | GetRemindersPermissions
  | RequestRemindersPermissions
  | GetReminderLists
  | GetDefaultReminderList
  | CreateReminderList
  | DeleteReminderList
  | GetReminders
  | GetReminder
  | CreateReminder
  | UpdateReminder
  | DeleteReminder

export const layer = Layer.mergeAll(
  IsRemindersAvailable.layer,
  GetRemindersPermissions.layer,
  RequestRemindersPermissions.layer,
  GetReminderLists.layer,
  GetDefaultReminderList.layer,
  CreateReminderList.layer,
  DeleteReminderList.layer,
  GetReminders.layer,
  GetReminder.layer,
  CreateReminder.layer,
  UpdateReminder.layer,
  DeleteReminder.layer
)

// Subscriptions

/**
 * Sends `handler()` when the store changes, in this app or another: iOS's
 * `EKEventStoreChanged`, which also fires for calendar changes, since
 * EventKit keeps events and reminders in one store. Re-read what you show
 * when it fires. Sends nothing on Android.
 *
 * ```ts
 * subscriptions: ({ model }) => [model.granted && Reminders.onChange(() => Message.ChangedReminders())]
 * ```
 */
export const onChange = <Msg>(handler: () => Msg): Subscription.Subscription<Msg> =>
  Subscription.make(
    "effect-ui-nitro/remindersChange",
    Stream.callback<void>((queue) =>
      Effect.acquireRelease(
        Effect.sync((): RemindersListenerSubscription | undefined => {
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
