// Calendars and events as Commands: each tap issues one, and the outcome
// comes back as a message the screen prints, newest first. With full access
// it also watches for changes, so edits in the Calendar app show up here.
// The native side is Modules/Calendar.
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Calendar from "../effect-ui-nitro/Calendar"
import * as Color from "../effect-ui-nitro/Color"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import { PermissionResponse } from "../effect-ui-nitro/Permission"

const CalendarDemoMessage = UiSchema.TaggedEnum({
  ClickedCheck: { level: Calendar.AccessLevel },
  ClickedRequest: { level: Calendar.AccessLevel },
  ClickedListCalendars: {},
  ClickedCreateCalendar: {},
  ClickedDeleteCalendar: {},
  ClickedCreateEvent: {},
  ClickedListEvents: {},
  ClickedUpdateEvent: {},
  ClickedDeleteEvent: {},
  ClickedAddSheet: {},
  ClickedEditSheet: {},
  ClickedOpenEvent: {},
  ClickedMissingEvent: {},
  ClickedBadDates: {},
  GotPermission: { label: Schema.String, level: Calendar.AccessLevel, response: PermissionResponse },
  GotCalendars: { calendars: Schema.Array(Calendar.Calendar) },
  CreatedCalendar: { calendar: Calendar.Calendar },
  DeletedCalendar: {},
  SavedEvent: { label: Schema.String, event: Calendar.Event },
  GotEvents: { events: Schema.Array(Calendar.Event) },
  DeletedEvent: {},
  ClosedScreen: { label: Schema.String, result: Calendar.DialogResult },
  ChangedCalendar: {},
  Failed: { label: Schema.String, error: Schema.String }
})
type CalendarDemoMessage = typeof CalendarDemoMessage.Type

const failed = (label: string) => (error: Calendar.CalendarError) =>
  CalendarDemoMessage.Failed({ label, error: `${error._tag}: ${error.message}` })

const time = (date: Date) => date.toTimeString().slice(0, 5)
const day = (date: Date) => date.toDateString().slice(0, 10)
const describeEvent = (event: Calendar.Event) =>
  `"${event.title}" ${day(event.startDate)} ${event.allDay ? "all day" : `${time(event.startDate)}–${time(event.endDate)}`}` +
  (event.recurrenceRule ? `, ${event.recurrenceRule.frequency}` : "") +
  (event.alarms.length > 0 ? `, alarm ${event.alarms.map((a) => a.relativeOffset).join("/")} min` : "")

/** Tomorrow at `hour`:00 local time. */
const tomorrowAt = (hour: number) => {
  const date = new Date()
  date.setDate(date.getDate() + 1)
  date.setHours(hour, 0, 0, 0)
  return date
}

// The range the demo lists: today and the next week.
const range = () => {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const end = new Date(start)
  end.setDate(end.getDate() + 8)
  return { startDate: start, endDate: end }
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

export const CalendarDemo = NitroUi.component({
  name: "CalendarDemo",
  model: Schema.Struct({
    lines: Schema.Array(Schema.String),
    /** Full access: watch for changes. */
    watching: Schema.Boolean,
    changes: Schema.Number,
    calendarId: Schema.optional(Schema.String),
    eventId: Schema.optional(Schema.String)
  }),
  message: CalendarDemoMessage
}).make({
  init: ($) =>
    $.set({ lines: [] as ReadonlyArray<string>, watching: false, changes: 0 }).run(
      Calendar.GetCalendarPermissions.make({ level: "full" }).pipe(Command.match({
        onSuccess: (response) => CalendarDemoMessage.GotPermission({ label: "Full access", level: "full", response }),
        onFailure: failed("Full access")
      }))
    ),
  update: {
    ClickedCheck: ($, { level }) => {
      const label = level === "full" ? "Full access" : "Write-only access"
      return $.run(Calendar.GetCalendarPermissions.make({ level }).pipe(Command.match({
        onSuccess: (response) => CalendarDemoMessage.GotPermission({ label, level, response }),
        onFailure: failed(label)
      })))
    },
    // iOS 17+ asks for write-only access separately; Android asks for read and write either way.
    ClickedRequest: ($, { level }) => {
      const label = level === "full" ? "Requested full access" : "Requested write-only access"
      return $.run(Calendar.RequestCalendarPermissions.make({ level }).pipe(Command.match({
        onSuccess: (response) => CalendarDemoMessage.GotPermission({ label, level, response }),
        onFailure: failed(label)
      })))
    },
    GotPermission: ($, { label, level, response: { status, canAskAgain } }) =>
      $.evolve({
        lines: (lines) => log(lines, `${label}: ${status}${canAskAgain ? "" : " (can't ask again)"}.`),
        watching: (watching) => (level === "full" ? status === "granted" : watching)
      }),
    ClickedListCalendars: ($) =>
      $.run(Calendar.GetCalendars.make().pipe(Command.match({
        onSuccess: (calendars) => CalendarDemoMessage.GotCalendars({ calendars }),
        onFailure: failed("Calendars")
      }))),
    GotCalendars: ($, { calendars }) =>
      $.evolve({
        lines: (lines) =>
          log(
            lines,
            `Calendars: ${calendars.length}.`,
            ...calendars.slice(0, 6).map((c) =>
              `  ${c.title} (${c.sourceName})${c.allowsModifications ? "" : ", read-only"}${c.isPrimary ? ", default" : ""}`
            )
          )
      }),
    ClickedCreateCalendar: ($) =>
      $.run(Calendar.CreateCalendar.make({ title: "Effect UI Demo", color: "#FF9500" }).pipe(Command.match({
        onSuccess: (calendar) => CalendarDemoMessage.CreatedCalendar({ calendar }),
        onFailure: failed("Create calendar")
      }))),
    CreatedCalendar: ($, { calendar }) =>
      $.evolve({
        lines: (lines) => log(lines, `Created calendar "${calendar.title}" in ${calendar.sourceName}.`),
        calendarId: () => calendar.id
      }),
    ClickedDeleteCalendar: ($) =>
      $.model.calendarId === undefined
        ? $
        : $.run(Calendar.DeleteCalendar.make({ id: $.model.calendarId }).pipe(Command.match({
          onSuccess: () => CalendarDemoMessage.DeletedCalendar(),
          onFailure: failed("Delete calendar")
        }))),
    DeletedCalendar: ($) =>
      $.evolve({
        lines: (lines) => log(lines, "Deleted the demo calendar and its events."),
        calendarId: () => undefined,
        eventId: () => undefined
      }),
    // Tomorrow 10:00–11:00, daily three times, with an alarm a quarter of an hour before.
    // Without a demo calendar it goes to the default one, which is what write-only access allows.
    ClickedCreateEvent: ($) =>
      $.run(Calendar.CreateEvent.make({
        ...($.model.calendarId !== undefined ? { calendarId: $.model.calendarId } : {}),
        title: "Effect UI demo event",
        startDate: tomorrowAt(10),
        endDate: tomorrowAt(11),
        location: "Somewhere nice",
        notes: "Made by the Calendar demo.",
        recurrenceRule: { frequency: "daily", occurrences: 3 },
        alarms: [{ relativeOffset: -15 }]
      }).pipe(Command.match({
        onSuccess: (event) => CalendarDemoMessage.SavedEvent({ label: "Created", event }),
        onFailure: failed("Create event")
      }))),
    SavedEvent: ($, { label, event }) =>
      $.evolve({ lines: (lines) => log(lines, `${label} ${describeEvent(event)}.`), eventId: () => event.id }),
    ClickedListEvents: ($) =>
      $.run(Calendar.GetEvents.make({
        ...range(),
        ...($.model.calendarId !== undefined ? { calendarIds: [$.model.calendarId] } : {})
      }).pipe(Command.match({
        onSuccess: (events) => CalendarDemoMessage.GotEvents({ events }),
        onFailure: failed("Events")
      }))),
    GotEvents: ($, { events }) =>
      $.evolve({
        lines: (lines) =>
          log(lines, `Events this week: ${events.length}.`, ...events.slice(0, 6).map((e) => `  ${describeEvent(e)}`))
      }),
    // The whole series moves to 14:00–15:30 and is renamed.
    ClickedUpdateEvent: ($) =>
      $.model.eventId === undefined
        ? $
        : $.run(Calendar.UpdateEvent.make({
          id: $.model.eventId,
          title: "Effect UI demo event (moved)",
          startDate: new Date(tomorrowAt(14)),
          endDate: new Date(tomorrowAt(15).getTime() + 30 * 60_000)
        }).pipe(Command.match({
          onSuccess: (event) => CalendarDemoMessage.SavedEvent({ label: "Updated", event }),
          onFailure: failed("Update event")
        }))),
    ClickedDeleteEvent: ($) =>
      $.model.eventId === undefined
        ? $
        : $.run(Calendar.DeleteEvent.make({ id: $.model.eventId }).pipe(Command.match({
          onSuccess: () => CalendarDemoMessage.DeletedEvent(),
          onFailure: failed("Delete event")
        }))),
    DeletedEvent: ($) =>
      $.evolve({ lines: (lines) => log(lines, "Deleted the event (the whole series)."), eventId: () => undefined }),
    // Tap Cancel in the sheet for the cancel path: `canceled` on iOS.
    ClickedAddSheet: ($) =>
      $.run(Calendar.CreateEventInCalendar.make({
        title: "From the add-event sheet",
        startDate: tomorrowAt(16),
        endDate: tomorrowAt(17),
        location: "Prefilled by the demo"
      }).pipe(Command.match({
        onSuccess: (result) => CalendarDemoMessage.ClosedScreen({ label: "Add-event sheet", result }),
        onFailure: failed("Add-event sheet")
      }))),
    ClickedEditSheet: ($) =>
      $.model.eventId === undefined
        ? $
        : $.run(Calendar.EditEventInCalendar.make({ id: $.model.eventId }).pipe(Command.match({
          onSuccess: (result) => CalendarDemoMessage.ClosedScreen({ label: "Edit sheet", result }),
          onFailure: failed("Edit sheet")
        }))),
    ClickedOpenEvent: ($) =>
      $.model.eventId === undefined
        ? $
        : $.run(Calendar.OpenEventInCalendar.make({ id: $.model.eventId }).pipe(Command.match({
          onSuccess: (result) => CalendarDemoMessage.ClosedScreen({ label: "Event screen", result }),
          onFailure: failed("Event screen")
        }))),
    ClosedScreen: ($, { label, result }) =>
      $.evolve({ lines: (lines) => log(lines, `${label}: ${result.action}${result.id ? " (event saved)" : ""}.`) }),
    // The typed failures: no such event, and an end before the start.
    ClickedMissingEvent: ($) =>
      $.run(Calendar.GetEvent.make({ id: "999999999" }).pipe(Command.match({
        onSuccess: (event) => CalendarDemoMessage.SavedEvent({ label: "Unexpectedly found", event }),
        onFailure: failed("Missing event")
      }))),
    ClickedBadDates: ($) =>
      $.run(Calendar.CreateEvent.make({ title: "Backwards", startDate: tomorrowAt(11), endDate: tomorrowAt(10) }).pipe(
        Command.match({
          onSuccess: (event) => CalendarDemoMessage.SavedEvent({ label: "Unexpectedly created", event }),
          onFailure: failed("Backwards event")
        })
      )),
    ChangedCalendar: ($) => $.evolve({ changes: (changes) => changes + 1 }),
    Failed: ($, { label, error }) => $.evolve({ lines: (lines) => log(lines, `${label}: ${error}`) })
  },
  subscriptions: ({ model }) => [model.watching && Calendar.onChange(() => CalendarDemoMessage.ChangedCalendar())],
  view: (h, { lines, watching, changes, calendarId, eventId }) => {
    // One system screen at a time.
    const screenOpen = h.isRunning(Calendar.CreateEventInCalendar) || h.isRunning(Calendar.EditEventInCalendar) ||
      h.isRunning(Calendar.OpenEventInCalendar)
    const press = (message: CalendarDemoMessage): CalendarDemoMessage | undefined => (screenOpen ? undefined : message)
    const withEvent = (message: CalendarDemoMessage) => (eventId === undefined ? undefined : press(message))
    return h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "EventKit on iOS, CalendarContract on Android. Outcomes appear below, newest first."
        ),
        h.text.typography({ fontSize: 15 }).children(
          watching ? `Watching for changes: ${changes} so far.` : "Not watching for changes (needs full access)."
        ),
        h.view.layout({ marginVertical: 6, gap: 4 }).children(
          ...(lines.length === 0 ? ["Nothing yet."] : lines).map((line, index) =>
            h.text.typography({ fontSize: 15, color: index === 0 ? Color.system.label : Color.system.secondaryLabel })
              .children(line)
          ),
          ...(screenOpen ? [h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children("Calendar screen open…")] : [])
        ),
        Section(h, "Access"),
        Button(h, "Check full access", press(CalendarDemoMessage.ClickedCheck({ level: "full" }))),
        Button(h, "Request full access", press(CalendarDemoMessage.ClickedRequest({ level: "full" }))),
        Button(h, "Check write-only access", press(CalendarDemoMessage.ClickedCheck({ level: "write-only" }))),
        Button(h, "Request write-only access (iOS 17+)", press(CalendarDemoMessage.ClickedRequest({ level: "write-only" }))),
        Section(h, "Calendars"),
        Button(h, "List calendars", press(CalendarDemoMessage.ClickedListCalendars())),
        Button(h, "Create the demo calendar", calendarId === undefined ? press(CalendarDemoMessage.ClickedCreateCalendar()) : undefined),
        Button(h, "Delete the demo calendar", calendarId === undefined ? undefined : press(CalendarDemoMessage.ClickedDeleteCalendar())),
        Section(h, calendarId === undefined ? "Events (default calendar)" : "Events (demo calendar)"),
        Button(h, "Create an event tomorrow", press(CalendarDemoMessage.ClickedCreateEvent())),
        Button(h, "List this week's events", press(CalendarDemoMessage.ClickedListEvents())),
        Button(h, "Move and rename the event", withEvent(CalendarDemoMessage.ClickedUpdateEvent())),
        Button(h, "Delete the event", withEvent(CalendarDemoMessage.ClickedDeleteEvent())),
        Section(h, "System screens"),
        Button(h, "Open the add-event sheet", press(CalendarDemoMessage.ClickedAddSheet())),
        Button(h, "Edit the event in the system editor", withEvent(CalendarDemoMessage.ClickedEditSheet())),
        Button(h, "Show the event", withEvent(CalendarDemoMessage.ClickedOpenEvent())),
        Section(h, "Typed failures"),
        Button(h, "Get a missing event (fails)", press(CalendarDemoMessage.ClickedMissingEvent())),
        Button(h, "Create an event ending before it starts (fails)", press(CalendarDemoMessage.ClickedBadDates()))
      )
    )
  }
})
