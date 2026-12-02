// Reminder lists and reminders as Commands: each tap issues one, and the
// outcome comes back as a message the screen prints, newest first. With
// access it also watches for changes, so edits in the Reminders app show up
// here. The native side is Modules/Reminders. Android has no reminders
// store, so there every button prints `RemindersUnsupported`.
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import { PermissionResponse } from "../effect-ui-nitro/Permission"
import * as Reminders from "../effect-ui-nitro/Reminders"

const RemindersDemoMessage = UiSchema.TaggedEnum({
  GotAvailable: { available: Schema.Boolean },
  ClickedCheck: {},
  ClickedRequest: {},
  ClickedListLists: {},
  ClickedCreateList: {},
  ClickedDeleteList: {},
  ClickedCreateReminder: {},
  ClickedListIncomplete: {},
  ClickedListCompleted: {},
  ClickedComplete: {},
  ClickedUpdate: {},
  ClickedDelete: {},
  ClickedMissingReminder: {},
  ClickedMissingList: {},
  ClickedBadDates: {},
  GotPermission: { label: Schema.String, response: PermissionResponse },
  GotLists: { lists: Schema.Array(Reminders.ReminderList) },
  CreatedList: { list: Reminders.ReminderList },
  DeletedList: {},
  SavedReminder: { label: Schema.String, reminder: Reminders.Reminder },
  GotReminders: { label: Schema.String, reminders: Schema.Array(Reminders.Reminder) },
  DeletedReminder: {},
  ChangedReminders: {},
  Failed: { label: Schema.String, error: Schema.String }
})
type RemindersDemoMessage = typeof RemindersDemoMessage.Type

const failed = (label: string) => (error: Reminders.RemindersError) =>
  RemindersDemoMessage.Failed({ label, error: `${error._tag}: ${error.message}` })

const time = (date: Date) => date.toTimeString().slice(0, 5)
const day = (date: Date) => date.toDateString().slice(0, 10)
const describeReminder = (reminder: Reminders.Reminder) =>
  `"${reminder.title}"` +
  (reminder.dueDate ? `, due ${day(reminder.dueDate)}${reminder.allDay ? "" : ` ${time(reminder.dueDate)}`}` : ", no due date") +
  (reminder.priority !== "none" ? `, ${reminder.priority} priority` : "") +
  (reminder.alarms.length > 0 ? `, ${reminder.alarms.length} alarm${reminder.alarms.length > 1 ? "s" : ""}` : "") +
  (reminder.url ? ", with URL" : "") +
  (reminder.completed ? `, done${reminder.completionDate ? ` ${time(reminder.completionDate)}` : ""}` : "")

/** `days` from today at `hour`:00 local time. */
const at = (days: number, hour: number) => {
  const date = new Date()
  date.setDate(date.getDate() + days)
  date.setHours(hour, 0, 0, 0)
  return date
}

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg | undefined) => {
  const box = h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill, opacity: onPress === undefined ? 0.5 : 1 })
  return (onPress === undefined ? box : box.on("press", onPress))
    .children(h.text.typography({ fontSize: 17, color: Color.system.blue }).children(label))
}

const Section = <Msg>(h: NitroUi.H<Msg>, title: string) =>
  h.text.typography({ fontSize: 13, color: Color.system.secondaryLabel }).layout({ marginTop: 8 }).children(title.toUpperCase())

const log = (lines: ReadonlyArray<string>, ...added: ReadonlyArray<string>) => [...added, ...lines].slice(0, 10)

export const RemindersDemo = NitroUi.component({
  name: "RemindersDemo",
  model: Schema.Struct({
    lines: Schema.Array(Schema.String),
    /** Unknown until the first check. */
    available: Schema.optional(Schema.Boolean),
    /** Access granted: watch for changes. */
    watching: Schema.Boolean,
    changes: Schema.Number,
    listId: Schema.optional(Schema.String),
    reminderId: Schema.optional(Schema.String)
  }),
  message: RemindersDemoMessage
}).make({
  init: ($) =>
    $.set({ lines: [] as ReadonlyArray<string>, watching: false, changes: 0 }).run(
      Reminders.IsRemindersAvailable.make().pipe(Command.map((available) => RemindersDemoMessage.GotAvailable({ available })))
    ),
  update: {
    // Only check access where there's a store; Android would fail with RemindersUnsupported.
    GotAvailable: ($, { available }) => {
      const next = $.evolve({
        available: () => available,
        lines: (lines) =>
          log(lines, available ? "Reminders are available." : "Reminders are unavailable on this platform (no system store).")
      })
      return available
        ? next.run(Reminders.GetRemindersPermissions.make().pipe(Command.match({
          onSuccess: (response) => RemindersDemoMessage.GotPermission({ label: "Access", response }),
          onFailure: failed("Access")
        })))
        : next
    },
    ClickedCheck: ($) =>
      $.run(Reminders.GetRemindersPermissions.make().pipe(Command.match({
        onSuccess: (response) => RemindersDemoMessage.GotPermission({ label: "Access", response }),
        onFailure: failed("Access")
      }))),
    ClickedRequest: ($) =>
      $.run(Reminders.RequestRemindersPermissions.make().pipe(Command.match({
        onSuccess: (response) => RemindersDemoMessage.GotPermission({ label: "Requested access", response }),
        onFailure: failed("Requested access")
      }))),
    GotPermission: ($, { label, response: { status, canAskAgain } }) =>
      $.evolve({
        lines: (lines) => log(lines, `${label}: ${status}${canAskAgain ? "" : " (can't ask again)"}.`),
        watching: () => status === "granted"
      }),
    ClickedListLists: ($) =>
      $.run(Reminders.GetReminderLists.make().pipe(Command.match({
        onSuccess: (lists) => RemindersDemoMessage.GotLists({ lists }),
        onFailure: failed("Lists")
      }))),
    GotLists: ($, { lists }) =>
      $.evolve({
        lines: (lines) =>
          log(
            lines,
            `Reminder lists: ${lists.length}.`,
            ...lists.slice(0, 6).map((l) =>
              `  ${l.title} (${l.sourceName})${l.allowsModifications ? "" : ", read-only"}${l.isDefault ? ", default" : ""}`
            )
          )
      }),
    ClickedCreateList: ($) =>
      $.run(Reminders.CreateReminderList.make({ title: "Effect UI Demo", color: "#AF52DE" }).pipe(Command.match({
        onSuccess: (list) => RemindersDemoMessage.CreatedList({ list }),
        onFailure: failed("Create list")
      }))),
    CreatedList: ($, { list }) =>
      $.evolve({
        lines: (lines) => log(lines, `Created list "${list.title}" in ${list.sourceName}.`),
        listId: () => list.id
      }),
    ClickedDeleteList: ($) =>
      $.model.listId === undefined
        ? $
        : $.run(Reminders.DeleteReminderList.make({ id: $.model.listId }).pipe(Command.match({
          onSuccess: () => RemindersDemoMessage.DeletedList(),
          onFailure: failed("Delete list")
        }))),
    DeletedList: ($) =>
      $.evolve({
        lines: (lines) => log(lines, "Deleted the demo list and its reminders."),
        listId: () => undefined,
        reminderId: () => undefined
      }),
    // Due tomorrow at 09:00, high priority, an alarm a quarter of an hour before.
    // Without a demo list it goes to the default one.
    ClickedCreateReminder: ($) =>
      $.run(Reminders.CreateReminder.make({
        ...($.model.listId !== undefined ? { listId: $.model.listId } : {}),
        title: "Effect UI demo reminder",
        notes: "Made by the Reminders demo.",
        url: "https://effect.website",
        dueDate: at(1, 9),
        priority: "high",
        alarms: [{ relativeOffset: -15 }]
      }).pipe(Command.match({
        onSuccess: (reminder) => RemindersDemoMessage.SavedReminder({ label: "Created", reminder }),
        onFailure: failed("Create reminder")
      }))),
    SavedReminder: ($, { label, reminder }) =>
      $.evolve({ lines: (lines) => log(lines, `${label} ${describeReminder(reminder)}.`), reminderId: () => reminder.id }),
    ClickedListIncomplete: ($) =>
      $.run(Reminders.GetReminders.make({
        status: "incomplete",
        ...($.model.listId !== undefined ? { listIds: [$.model.listId] } : {})
      }).pipe(Command.match({
        onSuccess: (reminders) => RemindersDemoMessage.GotReminders({ label: "Incomplete", reminders }),
        onFailure: failed("Incomplete")
      }))),
    // Completed in the last day.
    ClickedListCompleted: ($) =>
      $.run(Reminders.GetReminders.make({
        status: "completed",
        startDate: new Date(Date.now() - 24 * 60 * 60_000),
        endDate: new Date(Date.now() + 60_000),
        ...($.model.listId !== undefined ? { listIds: [$.model.listId] } : {})
      }).pipe(Command.match({
        onSuccess: (reminders) => RemindersDemoMessage.GotReminders({ label: "Completed today", reminders }),
        onFailure: failed("Completed")
      }))),
    GotReminders: ($, { label, reminders }) =>
      $.evolve({
        lines: (lines) => log(lines, `${label}: ${reminders.length}.`, ...reminders.slice(0, 6).map((r) => `  ${describeReminder(r)}`))
      }),
    ClickedComplete: ($) =>
      $.model.reminderId === undefined
        ? $
        : $.run(Reminders.UpdateReminder.make({ id: $.model.reminderId, completed: true }).pipe(Command.match({
          onSuccess: (reminder) => RemindersDemoMessage.SavedReminder({ label: "Completed", reminder }),
          onFailure: failed("Complete")
        }))),
    // Renamed, due the day after tomorrow as a whole day, low priority, URL removed.
    ClickedUpdate: ($) =>
      $.model.reminderId === undefined
        ? $
        : $.run(Reminders.UpdateReminder.make({
          id: $.model.reminderId,
          title: "Effect UI demo reminder (moved)",
          dueDate: at(2, 0),
          allDay: true,
          priority: "low",
          url: null
        }).pipe(Command.match({
          onSuccess: (reminder) => RemindersDemoMessage.SavedReminder({ label: "Updated", reminder }),
          onFailure: failed("Update")
        }))),
    ClickedDelete: ($) =>
      $.model.reminderId === undefined
        ? $
        : $.run(Reminders.DeleteReminder.make({ id: $.model.reminderId }).pipe(Command.match({
          onSuccess: () => RemindersDemoMessage.DeletedReminder(),
          onFailure: failed("Delete reminder")
        }))),
    DeletedReminder: ($) =>
      $.evolve({ lines: (lines) => log(lines, "Deleted the reminder."), reminderId: () => undefined }),
    // The typed failures: no such reminder, no such list, a start after the due date.
    ClickedMissingReminder: ($) =>
      $.run(Reminders.GetReminder.make({ id: "missing-reminder" }).pipe(Command.match({
        onSuccess: (reminder) => RemindersDemoMessage.SavedReminder({ label: "Unexpectedly found", reminder }),
        onFailure: failed("Missing reminder")
      }))),
    ClickedMissingList: ($) =>
      $.run(Reminders.CreateReminder.make({ listId: "missing-list", title: "Nowhere" }).pipe(Command.match({
        onSuccess: (reminder) => RemindersDemoMessage.SavedReminder({ label: "Unexpectedly created", reminder }),
        onFailure: failed("Missing list")
      }))),
    ClickedBadDates: ($) =>
      $.run(Reminders.CreateReminder.make({ title: "Backwards", startDate: at(2, 9), dueDate: at(1, 9) }).pipe(
        Command.match({
          onSuccess: (reminder) => RemindersDemoMessage.SavedReminder({ label: "Unexpectedly created", reminder }),
          onFailure: failed("Backwards reminder")
        })
      )),
    ChangedReminders: ($) => $.evolve({ changes: (changes) => changes + 1 }),
    Failed: ($, { label, error }) => $.evolve({ lines: (lines) => log(lines, `${label}: ${error}`) })
  },
  subscriptions: ({ model }) => [model.watching && Reminders.onChange(() => RemindersDemoMessage.ChangedReminders())],
  view: (h, { lines, available, watching, changes, listId, reminderId }) => {
    const withReminder = (message: RemindersDemoMessage) => (reminderId === undefined ? undefined : message)
    return h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "EventKit on iOS. Android has no reminders store, so every action there fails with RemindersUnsupported. Outcomes appear below, newest first."
        ),
        h.text.typography({ fontSize: 15 }).children(
          available === false
            ? "Unavailable on this platform."
            : watching
            ? `Watching for changes: ${changes} so far.`
            : "Not watching for changes (needs access)."
        ),
        h.view.layout({ marginVertical: 6, gap: 4 }).children(
          ...(lines.length === 0 ? ["Nothing yet."] : lines).map((line, index) =>
            h.text.typography({ fontSize: 15, color: index === 0 ? Color.system.label : Color.system.secondaryLabel })
              .children(line)
          )
        ),
        Section(h, "Access"),
        Button(h, "Check access", RemindersDemoMessage.ClickedCheck()),
        Button(h, "Request access", RemindersDemoMessage.ClickedRequest()),
        Section(h, "Lists"),
        Button(h, "List reminder lists", RemindersDemoMessage.ClickedListLists()),
        Button(h, "Create the demo list", listId === undefined ? RemindersDemoMessage.ClickedCreateList() : undefined),
        Button(h, "Delete the demo list", listId === undefined ? undefined : RemindersDemoMessage.ClickedDeleteList()),
        Section(h, listId === undefined ? "Reminders (default list)" : "Reminders (demo list)"),
        Button(h, "Create a reminder due tomorrow", RemindersDemoMessage.ClickedCreateReminder()),
        Button(h, "List incomplete reminders", RemindersDemoMessage.ClickedListIncomplete()),
        Button(h, "List reminders completed today", RemindersDemoMessage.ClickedListCompleted()),
        Button(h, "Complete the reminder", withReminder(RemindersDemoMessage.ClickedComplete())),
        Button(h, "Move and rename the reminder", withReminder(RemindersDemoMessage.ClickedUpdate())),
        Button(h, "Delete the reminder", withReminder(RemindersDemoMessage.ClickedDelete())),
        Section(h, "Typed failures"),
        Button(h, "Get a missing reminder (fails)", RemindersDemoMessage.ClickedMissingReminder()),
        Button(h, "Create in a missing list (fails)", RemindersDemoMessage.ClickedMissingList()),
        Button(h, "Create a reminder that starts after it's due (fails)", RemindersDemoMessage.ClickedBadDates())
      )
    )
  }
})
