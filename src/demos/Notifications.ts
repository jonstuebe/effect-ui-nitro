// Local notifications as Commands and Subscriptions: each tap issues one
// notifications Command, and its result comes back as a line of text.
// Delivered and tapped notifications arrive through Subscriptions, and the
// permission's live state through Permissions.onChange. The native side is
// Modules/Notifications.
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import * as Notifications from "../effect-ui-nitro/Notifications"
import { PermissionResponse } from "../effect-ui-nitro/Permission"
import * as Permissions from "../effect-ui-nitro/Permissions"

const NotificationsDemoMessage = UiSchema.TaggedEnum({
  ClickedRequestPermission: {},
  ClickedShowNow: {},
  ClickedInFiveSeconds: {},
  ClickedAtDate: {},
  ClickedDaily: {},
  ClickedPastDate: {},
  ClickedList: {},
  ClickedCancelFive: {},
  ClickedCancelAll: {},
  ClickedDismissAll: {},
  ClickedToggleForeground: {},
  ClickedReadLastTap: {},
  ClickedSetBadge: {},
  ClickedReadBadge: {},
  ClickedClearBadge: {},
  ClickedCreateChannel: {},
  ClickedListChannels: {},
  ClickedPostInChannel: {},
  ClickedPostInMissingChannel: {},
  Showed: { result: Schema.String },
  Failed: { reason: Schema.String },
  SetForeground: { show: Schema.Boolean },
  ChangedPermission: { response: PermissionResponse },
  Received: { notification: Notifications.DeliveredNotification },
  Tapped: { response: Notifications.NotificationResponse }
})

// Every Command maps its result to the line the demo shows, and its typed
// failure to `Failed`.
const show = <A, R>(
  command: Command.Unmatched<A, Notifications.NotificationFailed | Permissions.PermissionFailed, R, "Effect">,
  describe: (value: A) => string
) =>
  command.pipe(Command.match({
    onSuccess: (value) => NotificationsDemoMessage.Showed({ result: describe(value) }),
    onFailure: ({ reason }) => NotificationsDemoMessage.Failed({ reason })
  }))

const schedule = (
  args: Parameters<typeof Notifications.Schedule.make>[0],
  describe: (identifier: string) => string
) => show(Notifications.Schedule.make(args), describe)

const describeTrigger = (trigger: Notifications.NotificationTrigger | undefined) => {
  switch (trigger?.type) {
    case "seconds":
      return `in ${trigger.seconds} s`
    case "date":
      return `at ${new Date(trigger.date).toLocaleTimeString()}`
    case "daily":
      return `daily at ${trigger.hour}:${String(trigger.minute).padStart(2, "0")}`
    default:
      return "now"
  }
}

const describeTap = (response: Notifications.NotificationResponse | undefined) =>
  response === undefined
    ? "none"
    : `"${response.notification.content.title}" (${response.notification.identifier}), data ${JSON.stringify(response.notification.content.data ?? {})}`

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg) =>
  h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill })
    .on("press", onPress)
    .children(h.text.typography({ fontSize: 17, color: Color.system.blue }).children(label))

const Section = <Msg>(h: NitroUi.H<Msg>, title: string) =>
  h.text.layout({ marginTop: 8 }).typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(title)

export const NotificationsDemo = NitroUi.component({
  name: "NotificationsDemo",
  model: Schema.Struct({
    result: Schema.String,
    permission: Schema.String,
    showInForeground: Schema.Boolean,
    received: Schema.Number,
    lastReceived: Schema.String,
    lastTap: Schema.String
  }),
  message: NotificationsDemoMessage
}).make({
  init: () => ({
    result: "Nothing done yet.",
    permission: "checking…",
    showInForeground: false,
    received: 0,
    lastReceived: "none",
    lastTap: "none"
  }),
  update: {
    ClickedRequestPermission: ($) =>
      $.run(show(Permissions.Request.make({ kind: "notifications" }), ({ status }) => `Requested permission: ${status}`)),
    ClickedShowNow: ($) =>
      $.run(schedule(
        { identifier: "now", content: { title: "Hello now", body: "Shown at once.", data: { from: "now" }, sound: true } },
        (id) => `Showed "${id}" now`
      )),
    ClickedInFiveSeconds: ($) =>
      $.run(schedule(
        {
          identifier: "in-5",
          content: { title: "Five seconds later", body: "Scheduled with a seconds trigger.", data: { from: "seconds" }, sound: true, badge: 1 },
          trigger: { type: "seconds", seconds: 5 }
        },
        (id) => `Scheduled "${id}" in 5 s`
      )),
    ClickedAtDate: ($) => {
      const date = Date.now() + 10_000
      return $.run(schedule(
        {
          identifier: "at-date",
          content: { title: "At a date", body: "Scheduled with a date trigger.", data: { from: "date" }, sound: true },
          trigger: { type: "date", date }
        },
        (id) => `Scheduled "${id}" at ${new Date(date).toLocaleTimeString()}`
      ))
    },
    ClickedDaily: ($) =>
      $.run(schedule(
        {
          identifier: "daily-9",
          content: { title: "Good morning", body: "A daily trigger, at 9:00.", data: { from: "daily" } },
          trigger: { type: "daily", hour: 9, minute: 0 }
        },
        (id) => `Scheduled "${id}" daily at 9:00`
      )),
    // Shows the typed failure path: the native side rejects a past date.
    ClickedPastDate: ($) =>
      $.run(schedule(
        { content: { title: "Never" }, trigger: { type: "date", date: 0 } },
        (id) => `Scheduled "${id}" in the past?`
      )),
    ClickedList: ($) =>
      $.run(show(Notifications.GetScheduled.make(), (scheduled) =>
        scheduled.length === 0
          ? "Scheduled: none"
          : `Scheduled (${scheduled.length}): ${scheduled.map((n) => `${n.identifier} ${describeTrigger(n.trigger)}`).join("; ")}`)),
    ClickedCancelFive: ($) => $.run(show(Notifications.Cancel.make({ identifier: "in-5" }), () => `Cancelled "in-5"`)),
    ClickedCancelAll: ($) => $.run(show(Notifications.CancelAll.make(), () => "Cancelled all scheduled")),
    ClickedDismissAll: ($) => $.run(show(Notifications.DismissAll.make(), () => "Dismissed all delivered")),
    ClickedToggleForeground: ($) => {
      const next = !$.model.showInForeground
      return $.run(Notifications.SetForegroundPresentation.make({ show: next, sound: next, badge: next }).pipe(Command.match({
        onSuccess: () => NotificationsDemoMessage.SetForeground({ show: next }),
        onFailure: ({ reason }) => NotificationsDemoMessage.Failed({ reason })
      })))
    },
    ClickedReadLastTap: ($) => $.run(show(Notifications.GetLastResponse.make(), (response) => `Last tap: ${describeTap(response)}`)),
    // On Android, the badge Commands are the typed failure: it has no badge count.
    ClickedSetBadge: ($) => $.run(show(Notifications.SetBadgeCount.make({ count: 3 }), () => "Set badge to 3")),
    ClickedReadBadge: ($) => $.run(show(Notifications.GetBadgeCount.make(), (count) => `Badge: ${count}`)),
    ClickedClearBadge: ($) => $.run(show(Notifications.SetBadgeCount.make({ count: 0 }), () => "Cleared badge")),
    ClickedCreateChannel: ($) =>
      $.run(show(
        Notifications.SetChannel.make({ id: "reminders", name: "Reminders", importance: "high", description: "The demo's reminders" }),
        () => `Created channel "reminders" (does nothing on iOS)`
      )),
    ClickedListChannels: ($) =>
      $.run(show(Notifications.GetChannels.make(), (channels) =>
        channels.length === 0
          ? "Channels: none (iOS has no channels)"
          : `Channels: ${channels.map((c) => `${c.id} "${c.name}" ${c.importance}`).join("; ")}`)),
    ClickedPostInChannel: ($) =>
      $.run(schedule(
        { identifier: "reminder", content: { title: "A reminder", body: "Posted in the Reminders channel.", data: { from: "channel" } }, channelId: "reminders" },
        (id) => `Showed "${id}" in "reminders"`
      )),
    // Fails on Android only: iOS ignores channels.
    ClickedPostInMissingChannel: ($) =>
      $.run(schedule(
        { content: { title: "Lost" }, channelId: "missing" },
        (id) => `Showed "${id}" (iOS ignores channels)`
      )),
    Showed: ($, { result }) => $.evolve({ result }),
    Failed: ($, { reason }) => $.evolve({ result: `Failed: ${reason}` }),
    SetForeground: ($, { show }) =>
      $.evolve({ showInForeground: show, result: `Show while open: ${show ? "on" : "off"}` }),
    ChangedPermission: ($, { response }) =>
      $.evolve({ permission: response.canAskAgain ? response.status : `${response.status} (use Settings)` }),
    Received: ($, { notification }) =>
      $.evolve({ received: $.model.received + 1, lastReceived: `"${notification.content.title}" (${notification.identifier})` }),
    Tapped: ($, { response }) => $.evolve({ lastTap: describeTap(response) })
  },
  subscriptions: () => [
    Permissions.onChange("notifications", (response) => NotificationsDemoMessage.ChangedPermission({ response })),
    Notifications.onReceived((notification) => NotificationsDemoMessage.Received({ notification })),
    Notifications.onResponse((response) => NotificationsDemoMessage.Tapped({ response }))
  ],
  view: (h, model) =>
    h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "UNUserNotificationCenter on iOS; NotificationManager and AlarmManager on Android. Schedule one, then leave the app to see it, or turn on Show while open."
        ),
        h.text.typography({ fontSize: 17 }).children(model.result),
        h.text.typography({ fontSize: 15 }).children(`Permission: ${model.permission}`),
        h.text.typography({ fontSize: 15 }).children(`Show while open: ${model.showInForeground ? "on" : "off"}`),
        h.text.typography({ fontSize: 15 }).children(`Received while open: ${model.received} (last: ${model.lastReceived})`),
        h.text.typography({ fontSize: 15 }).children(`Tapped while open: ${model.lastTap}`),
        Section(h, "PERMISSION"),
        Button(h, "Request permission", NotificationsDemoMessage.ClickedRequestPermission()),
        Section(h, "SCHEDULE"),
        Button(h, "Show now", NotificationsDemoMessage.ClickedShowNow()),
        Button(h, "In 5 seconds", NotificationsDemoMessage.ClickedInFiveSeconds()),
        Button(h, "At a date, 10 s from now", NotificationsDemoMessage.ClickedAtDate()),
        Button(h, "Daily at 9:00", NotificationsDemoMessage.ClickedDaily()),
        Button(h, "At a past date (fails)", NotificationsDemoMessage.ClickedPastDate()),
        Section(h, "MANAGE"),
        Button(h, "List scheduled", NotificationsDemoMessage.ClickedList()),
        Button(h, "Cancel the 5-second one", NotificationsDemoMessage.ClickedCancelFive()),
        Button(h, "Cancel all scheduled", NotificationsDemoMessage.ClickedCancelAll()),
        Button(h, "Dismiss all delivered", NotificationsDemoMessage.ClickedDismissAll()),
        Section(h, "WHILE OPEN"),
        Button(h, model.showInForeground ? "Turn Show while open off" : "Turn Show while open on", NotificationsDemoMessage.ClickedToggleForeground()),
        Button(h, "Read last tap (includes launch)", NotificationsDemoMessage.ClickedReadLastTap()),
        Section(h, "BADGE (IOS; FAILS ON ANDROID)"),
        Button(h, "Set badge to 3", NotificationsDemoMessage.ClickedSetBadge()),
        Button(h, "Read badge", NotificationsDemoMessage.ClickedReadBadge()),
        Button(h, "Clear badge", NotificationsDemoMessage.ClickedClearBadge()),
        Section(h, "CHANNELS (ANDROID)"),
        Button(h, "Create Reminders channel", NotificationsDemoMessage.ClickedCreateChannel()),
        Button(h, "List channels", NotificationsDemoMessage.ClickedListChannels()),
        Button(h, "Show now in Reminders", NotificationsDemoMessage.ClickedPostInChannel()),
        Button(h, "Show in a missing channel (fails on Android)", NotificationsDemoMessage.ClickedPostInMissingChannel())
      )
    )
})
