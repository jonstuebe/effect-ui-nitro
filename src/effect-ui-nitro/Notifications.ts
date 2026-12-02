// Local notifications as Effect UI Commands and Subscriptions. nitro-ui
// 0.3.0 has none, so the native side is the app-local module in
// Modules/Notifications, modelled on expo-notifications.
//
// Each action is a `Command.Service`: components issue
// `Notifications.Schedule.make(...)` and map the result with `Command.match`,
// the app provides `Notifications.layer` (NitroApp does), and a story or test
// can swap one in with `toLayer(...)`. The same actions are plain Effects too
// (`schedule`, `cancel`...), for use inside other Effects. Delivered and
// tapped notifications arrive through `onReceived` and `onResponse`.
//
// The permission is the Permissions module's `notifications` kind:
// `getPermissions` and `requestPermissions` here are those, as Expo's
// `Notifications.getPermissionsAsync` are.
import { Command, Subscription } from "@effect/ui"
import { type NotificationContent as NativeContent, Notifications as NativeNotifications, type NotificationRequest as NativeRequest } from "app-notifications"
import { Effect, Layer, Queue, Schema, Stream } from "effect"
import type { PermissionResponse } from "./Permission"
import * as Permissions from "./Permissions"

/** What a notification shows, as Expo's `NotificationContentInput`, trimmed. */
export const NotificationContent = Schema.Struct({
  title: Schema.String,
  body: Schema.optional(Schema.String),
  /** App data handed back when it arrives or is tapped. Not shown. */
  data: Schema.optional(Schema.Record(Schema.String, Schema.Json)),
  /** Plays the default sound. Off unless set, as in Expo. On Android 8+, the channel's importance also decides. */
  sound: Schema.optional(Schema.Boolean),
  /** iOS: sets the app icon's badge on delivery. Android: the number a launcher may show for it. */
  badge: Schema.optional(Schema.Number)
})
export type NotificationContent = typeof NotificationContent.Type

/**
 * When a notification fires, as Expo's triggers: `seconds` from now, at a
 * `date` (milliseconds since 1970, as `Date.getTime()`), or `daily` at an
 * hour and minute in the device's time zone. No trigger shows it now.
 */
export const NotificationTrigger = Schema.Union([
  Schema.Struct({ type: Schema.Literal("seconds"), seconds: Schema.Number }),
  Schema.Struct({ type: Schema.Literal("date"), date: Schema.Number }),
  Schema.Struct({ type: Schema.Literal("daily"), hour: Schema.Number, minute: Schema.Number })
])
export type NotificationTrigger = typeof NotificationTrigger.Type

const requestFields = {
  content: NotificationContent,
  trigger: Schema.optional(NotificationTrigger),
  /** Android: the channel to post in; left out, the `default` channel. iOS ignores it. */
  channelId: Schema.optional(Schema.String)
}

/** A scheduled notification, as `GetScheduled` lists it. */
export const ScheduledNotification = Schema.Struct({ identifier: Schema.String, ...requestFields })
export type ScheduledNotification = typeof ScheduledNotification.Type

/** A notification as it was delivered. */
export const DeliveredNotification = Schema.Struct({
  identifier: Schema.String,
  content: NotificationContent,
  /** When it was delivered, in milliseconds since 1970. */
  date: Schema.Number
})
export type DeliveredNotification = typeof DeliveredNotification.Type

/** The person tapped a notification. */
export const NotificationResponse = Schema.Struct({
  notification: DeliveredNotification,
  /** `default`: they tapped the notification itself, which opened the app. */
  actionIdentifier: Schema.String
})
export type NotificationResponse = typeof NotificationResponse.Type

/**
 * What a notification does when it arrives while the app is in the
 * foreground, as Expo's `NotificationBehavior`. All false until set: the
 * app hears about it through `onReceived`, but nothing shows.
 */
export const ForegroundPresentation = Schema.Struct({
  show: Schema.Boolean,
  sound: Schema.Boolean,
  /** iOS only. */
  badge: Schema.Boolean
})
export type ForegroundPresentation = typeof ForegroundPresentation.Type

/**
 * An Android channel's importance: `min` and `low` are silent, `default`
 * makes a sound, `high` and `max` also show a heads-up banner.
 */
export const ChannelImportance = Schema.Literals(["min", "low", "default", "high", "max"])
export type ChannelImportance = typeof ChannelImportance.Type

/** An Android notification channel: a category the person can tune in Settings. */
export const NotificationChannel = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  importance: ChannelImportance,
  description: Schema.optional(Schema.String)
})
export type NotificationChannel = typeof NotificationChannel.Type

/**
 * The notifications API refused: a trigger that would never fire (a past
 * date, an hour out of range), a channel that doesn't exist (Android), or
 * the badge count on Android, which has none.
 */
export class NotificationFailed extends Schema.TaggedError<NotificationFailed>()("NotificationFailed", {
  reason: Schema.String
}) {}

let native: NativeNotifications | undefined
const getNative = () => (native ??= new NativeNotifications())

const call = <A>(method: string, run: (notifications: NativeNotifications) => Promise<A>): Effect.Effect<A, NotificationFailed> =>
  Effect.tryPromise({
    try: () => run(getNative()),
    catch: (error) => new NotificationFailed({ reason: nativeReason(method, error) })
  })

// `data` crosses as JSON, so the native structs stay plain.
const toNativeContent = (content: NotificationContent): NativeContent => ({
  title: content.title,
  body: content.body,
  data: content.data === undefined ? undefined : JSON.stringify(content.data),
  sound: content.sound ?? false,
  badge: content.badge
})

const fromNativeContent = (content: NativeContent): NotificationContent => ({
  title: content.title,
  ...(content.body === undefined ? {} : { body: content.body }),
  ...(content.data === undefined ? {} : { data: parseData(content.data) }),
  sound: content.sound,
  ...(content.badge === undefined ? {} : { badge: content.badge })
})

const parseData = (json: string): NotificationContent["data"] => {
  try {
    const value: unknown = JSON.parse(json)
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value as NotificationContent["data"] : { value: json }
  } catch {
    return { value: json }
  }
}

const fromNativeTrigger = (trigger: NativeRequest["trigger"]): NotificationTrigger | undefined => {
  switch (trigger?.type) {
    case "seconds":
      return { type: "seconds", seconds: trigger.seconds ?? 0 }
    case "date":
      return { type: "date", date: trigger.date ?? 0 }
    case "daily":
      return { type: "daily", hour: trigger.hour ?? 0, minute: trigger.minute ?? 0 }
    default:
      return undefined
  }
}

const fromNativeDelivered = (notification: { identifier: string; content: NativeContent; date: number }): DeliveredNotification => ({
  identifier: notification.identifier,
  content: fromNativeContent(notification.content),
  date: notification.date
})

const fromNativeResponse = (response: { notification: Parameters<typeof fromNativeDelivered>[0]; actionIdentifier: string }): NotificationResponse => ({
  notification: fromNativeDelivered(response.notification),
  actionIdentifier: response.actionIdentifier
})

/**
 * Shows a notification now, or schedules it for its trigger, and succeeds
 * with its identifier. Giving an `identifier` replaces any notification
 * scheduled under it; left out, a UUID is made.
 */
export const schedule = (request: {
  readonly identifier?: string | undefined
  readonly content: NotificationContent
  readonly trigger?: NotificationTrigger | undefined
  readonly channelId?: string | undefined
}): Effect.Effect<string, NotificationFailed> =>
  call("scheduleNotification", (n) =>
    n.scheduleNotification({
      identifier: request.identifier,
      content: toNativeContent(request.content),
      trigger: request.trigger,
      channelId: request.channelId
    }))

/** Cancels a scheduled notification. An unknown identifier is ignored. */
export const cancel = (identifier: string) => call("cancelScheduledNotification", (n) => n.cancelScheduledNotification(identifier))
/** Cancels every scheduled notification. */
export const cancelAll = call("cancelAllScheduledNotifications", (n) => n.cancelAllScheduledNotifications())
/** The notifications waiting for their trigger, daily ones included. */
export const getScheduled: Effect.Effect<ReadonlyArray<ScheduledNotification>, NotificationFailed> = call(
  "getAllScheduledNotifications",
  (n) => n.getAllScheduledNotifications()
).pipe(Effect.map((requests) =>
  requests.map((request) => {
    const trigger = fromNativeTrigger(request.trigger)
    return {
      identifier: request.identifier ?? "",
      content: fromNativeContent(request.content),
      ...(trigger === undefined ? {} : { trigger }),
      ...(request.channelId === undefined ? {} : { channelId: request.channelId })
    }
  })
))
/** Removes this app's delivered notifications from the notification tray. */
export const dismissAll = call("dismissAllNotifications", (n) => n.dismissAllNotifications())
/** What a notification does when it arrives while the app is in the foreground. */
export const setForegroundPresentation = (presentation: ForegroundPresentation): Effect.Effect<void, NotificationFailed> =>
  Effect.try({
    try: () => getNative().setForegroundPresentation(presentation),
    catch: (error) => new NotificationFailed({ reason: nativeReason("setForegroundPresentation", error) })
  })
/** The last notification the person tapped, the one that launched the app included, or `undefined`. */
export const getLastResponse: Effect.Effect<NotificationResponse | undefined, NotificationFailed> = call(
  "getLastNotificationResponse",
  (n) => n.getLastNotificationResponse()
).pipe(Effect.map((response) => response && fromNativeResponse(response)))
/** iOS: the app icon's badge number. Fails on Android, which has none. */
export const getBadgeCount = call("getBadgeCount", (n) => n.getBadgeCount())
/** iOS: sets the app icon's badge number; 0 clears it. Fails on Android, which has none. */
export const setBadgeCount = (count: number) => call("setBadgeCount", (n) => n.setBadgeCount(count))
/** Android: creates or updates a channel. Does nothing on iOS, which has no channels. */
export const setChannel = (channel: NotificationChannel) => call("setNotificationChannel", (n) => n.setNotificationChannel(channel))
/** Android: deletes a channel. Does nothing on iOS. */
export const deleteChannel = (id: string) => call("deleteNotificationChannel", (n) => n.deleteNotificationChannel(id))
/** Android: this app's channels, `default` included. Empty on iOS. */
export const getChannels: Effect.Effect<ReadonlyArray<NotificationChannel>, NotificationFailed> = call(
  "getNotificationChannels",
  (n) => n.getNotificationChannels()
).pipe(Effect.map((channels) =>
  channels.map(({ id, name, importance, description }) => ({ id, name, importance, ...(description ? { description } : {}) }))
))

/** The notifications permission, without prompting. */
export const getPermissions: Effect.Effect<PermissionResponse, Permissions.PermissionFailed> = Permissions.get("notifications")
/** Asks for the notifications permission. Android before 13 grants it without asking. */
export const requestPermissions: Effect.Effect<PermissionResponse, Permissions.PermissionFailed> = Permissions.request("notifications")

/** Shows a notification now, or schedules it; succeeds with its identifier. */
export class Schedule extends Command.Service<Schedule>()("effect-ui-nitro/Notifications/Schedule", {
  args: { identifier: Schema.optional(Schema.String), ...requestFields },
  success: Schema.String,
  error: NotificationFailed
}) {
  static readonly layer = this.toLayer((request) => schedule(request))
}

/** Cancels a scheduled notification. */
export class Cancel extends Command.Service<Cancel>()("effect-ui-nitro/Notifications/Cancel", {
  args: { identifier: Schema.String },
  success: Schema.Void,
  error: NotificationFailed
}) {
  static readonly layer = this.toLayer(({ identifier }) => cancel(identifier))
}

/** Cancels every scheduled notification. */
export class CancelAll extends Command.Service<CancelAll>()("effect-ui-nitro/Notifications/CancelAll", {
  success: Schema.Void,
  error: NotificationFailed
}) {
  static readonly layer = this.toLayer(() => cancelAll)
}

/** Lists the notifications waiting for their trigger. */
export class GetScheduled extends Command.Service<GetScheduled>()("effect-ui-nitro/Notifications/GetScheduled", {
  success: Schema.Array(ScheduledNotification),
  error: NotificationFailed
}) {
  static readonly layer = this.toLayer(() => getScheduled)
}

/** Removes this app's delivered notifications from the tray. */
export class DismissAll extends Command.Service<DismissAll>()("effect-ui-nitro/Notifications/DismissAll", {
  success: Schema.Void,
  error: NotificationFailed
}) {
  static readonly layer = this.toLayer(() => dismissAll)
}

/** Sets what a notification does when it arrives while the app is in the foreground. */
export class SetForegroundPresentation extends Command.Service<SetForegroundPresentation>()(
  "effect-ui-nitro/Notifications/SetForegroundPresentation",
  { args: ForegroundPresentation.fields, success: Schema.Void, error: NotificationFailed }
) {
  static readonly layer = this.toLayer((presentation) => setForegroundPresentation(presentation))
}

/** Reads the last notification the person tapped, the one that launched the app included. */
export class GetLastResponse extends Command.Service<GetLastResponse>()("effect-ui-nitro/Notifications/GetLastResponse", {
  success: Schema.UndefinedOr(NotificationResponse),
  error: NotificationFailed
}) {
  static readonly layer = this.toLayer(() => getLastResponse)
}

/** iOS: reads the app icon's badge number. Fails on Android. */
export class GetBadgeCount extends Command.Service<GetBadgeCount>()("effect-ui-nitro/Notifications/GetBadgeCount", {
  success: Schema.Number,
  error: NotificationFailed
}) {
  static readonly layer = this.toLayer(() => getBadgeCount)
}

/** iOS: sets the app icon's badge number. Fails on Android. */
export class SetBadgeCount extends Command.Service<SetBadgeCount>()("effect-ui-nitro/Notifications/SetBadgeCount", {
  args: { count: Schema.Number },
  success: Schema.Void,
  error: NotificationFailed
}) {
  static readonly layer = this.toLayer(({ count }) => setBadgeCount(count))
}

/** Android: creates or updates a channel. Does nothing on iOS. */
export class SetChannel extends Command.Service<SetChannel>()("effect-ui-nitro/Notifications/SetChannel", {
  args: NotificationChannel.fields,
  success: Schema.Void,
  error: NotificationFailed
}) {
  static readonly layer = this.toLayer((channel) => setChannel(channel))
}

/** Android: deletes a channel. Does nothing on iOS. */
export class DeleteChannel extends Command.Service<DeleteChannel>()("effect-ui-nitro/Notifications/DeleteChannel", {
  args: { id: Schema.String },
  success: Schema.Void,
  error: NotificationFailed
}) {
  static readonly layer = this.toLayer(({ id }) => deleteChannel(id))
}

/** Android: lists this app's channels. Empty on iOS. */
export class GetChannels extends Command.Service<GetChannels>()("effect-ui-nitro/Notifications/GetChannels", {
  success: Schema.Array(NotificationChannel),
  error: NotificationFailed
}) {
  static readonly layer = this.toLayer(() => getChannels)
}

/** Every notifications Command. */
export type Commands =
  | Schedule
  | Cancel
  | CancelAll
  | GetScheduled
  | DismissAll
  | SetForegroundPresentation
  | GetLastResponse
  | GetBadgeCount
  | SetBadgeCount
  | SetChannel
  | DeleteChannel
  | GetChannels

/**
 * The live notifications Commands, on the native module. Building it
 * creates the native module, so on Android it starts watching for taps
 * (and re-arms scheduled alarms) as the app starts, not when a screen first
 * asks.
 */
export const layer = Layer.mergeAll(
  Schedule.layer,
  Cancel.layer,
  CancelAll.layer,
  GetScheduled.layer,
  DismissAll.layer,
  SetForegroundPresentation.layer,
  GetLastResponse.layer,
  GetBadgeCount.layer,
  SetBadgeCount.layer,
  SetChannel.layer,
  DeleteChannel.layer,
  GetChannels.layer,
  // A module that fails to load fails each Command instead of the whole app.
  Layer.effectDiscard(Effect.try(getNative).pipe(Effect.ignore))
)

/**
 * Sends `handler(notification)` for each notification delivered while the
 * app runs: only in the foreground on iOS (in the background the system
 * shows it and the app isn't told), while the process is alive on Android.
 *
 * ```ts
 * subscriptions: () => [Notifications.onReceived((notification) => Message.Received({ notification }))]
 * ```
 */
export const onReceived = <Msg>(handler: (notification: DeliveredNotification) => Msg): Subscription.Subscription<Msg> =>
  Subscription.make(
    "effect-ui-nitro/notificationReceived",
    Stream.callback<DeliveredNotification>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => getNative().addReceivedListener((notification) => Queue.offerUnsafe(queue, fromNativeDelivered(notification)))),
        (subscription) => Effect.sync(() => subscription.remove())
      )).pipe(Stream.map(handler))
  )

/**
 * Sends `handler(response)` each time the person taps one of this app's
 * notifications while a subscriber is listening. A tap that launched the
 * app came before any subscriber: read it with `GetLastResponse`.
 */
export const onResponse = <Msg>(handler: (response: NotificationResponse) => Msg): Subscription.Subscription<Msg> =>
  Subscription.make(
    "effect-ui-nitro/notificationResponse",
    Stream.callback<NotificationResponse>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => getNative().addResponseListener((response) => Queue.offerUnsafe(queue, fromNativeResponse(response)))),
        (subscription) => Effect.sync(() => subscription.remove())
      )).pipe(Stream.map(handler))
  )

/**
 * The native error's own message. Nitro prefixes it with the method
 * (`Notifications.scheduleNotification(...): `) on iOS, and on Android it's
 * the exception's whole description, its class name and stack trace included.
 */
const nativeReason = (method: string, error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  const firstLine = message.split("\n")[0]!
  return firstLine
    .replace(new RegExp(`^Notifications\\.${method}\\(\\.\\.\\.\\):\\s*`), "")
    .replace(/^[\w.$]+(Exception|Error):\s*/, "")
}
