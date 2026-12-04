// Sheets demo: what a native sheet can do, through the stack's screen
// options. A stack of its own presents each sheet as a modal screen, so the
// screen behind is this demo's home screen, with settings, a tap counter
// and the model's state.
//
// The model-driven sheet keeps its detent in the model: buttons change it
// and the sheet animates there; dragging sends `DetentChanged` back. Every
// sheet closes by a swipe down (the stack's pop) or by Done, which pops
// from the model. Each result shows as text, so a tester can read it off.
import { UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import * as Stack from "../effect-ui-nitro/navigation/Stack"
import type { ScreenElement, ScreenOptions } from "../effect-ui-nitro/navigation/StackElements"
import * as NitroUi from "../effect-ui-nitro/NitroUi"

const Preset = Schema.Literals(["mediumLarge", "large", "fractions", "fixed", "fixedLarge", "fit"])
type Preset = typeof Preset.Type

const presets: { readonly [K in Preset]: { readonly title: string; readonly detents: ScreenOptions["sheetAllowedDetents"]; readonly label: string } } = {
  mediumLarge: { title: "Medium + large", detents: [0.5, 1], label: "0.5, 1" },
  large: { title: "Large only", detents: [1], label: "1" },
  fractions: { title: "Small fractions", detents: [0.25, 0.5, 1], label: "0.25, 0.5, 1" },
  fixed: { title: "Fixed height", detents: [{ height: 240 }], label: "240 pt" },
  fixedLarge: { title: "Fixed + large", detents: [{ height: 240 }, 1], label: "240 pt, 1" },
  fit: { title: "Fit to contents", detents: "fitToContents", label: "fit to contents" }
}

const detentNames = ["small", "medium", "large"] as const

export const Route = UiSchema.TaggedEnum({
  Home: {},
  Preset: { preset: Preset },
  ModelDriven: {},
  Locked: {},
  List: { expands: Schema.Boolean },
  Form: {},
  Nested: { depth: Schema.Number }
})
export type Route = typeof Route.Type

const Corner = Schema.Literals(["system", "square", "round"])
const cornerRadius = { system: undefined, square: 0, round: 32 } as const

export const Message = UiSchema.TaggedEnum({
  Opened: { route: Route },
  WentBack: { count: Schema.Number },
  TappedDone: {},
  ToggledGrabber: {},
  CycledCorner: {},
  ToggledInitial: {},
  ToggledUndimmed: {},
  TappedBehind: {},
  SelectedDetent: { index: Schema.Number },
  DetentChanged: { index: Schema.Number },
  TriedToDismiss: {},
  ToggledLocked: {},
  Typed: { text: Schema.String }
})

const Model = Schema.Struct({
  stack: Stack.schema(Route),
  grabber: Schema.Boolean,
  corner: Corner,
  /** Opens presets at their highest detent instead of their lowest. */
  opensHigh: Schema.Boolean,
  /** Presets leave the screen behind undimmed at their lowest detent. */
  undimmed: Schema.Boolean,
  /** The open sheet's detent, as the model knows it. */
  detent: Schema.Number,
  /** Where each detent change came from, newest last. */
  detentLog: Schema.Array(Schema.String),
  locked: Schema.Boolean,
  dismissAttempts: Schema.Number,
  tapsBehind: Schema.Number,
  text: Schema.String,
  lastEvent: Schema.String
})
type Model = typeof Model.Type

const logDetent = (model: Model, entry: string) => [...model.detentLog, entry].slice(-4)

// The detent a route's sheet opens at.
const openingDetent = (model: Model, route: Route): number =>
  Route.match(route, {
    Home: () => 0,
    Preset: ({ preset }) => {
      const detents = presets[preset].detents
      const count = detents === "fitToContents" || detents === undefined ? 1 : detents.length
      return model.opensHigh ? count - 1 : 0
    },
    ModelDriven: () => 1,
    Locked: () => 0,
    List: () => 0,
    Form: () => 0,
    Nested: () => 0
  })

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg, tint: Color.Color = Color.system.blue) =>
  h.view
    .layout({ marginTop: 10, paddingVertical: 12, paddingHorizontal: 16, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill })
    .on("press", onPress)
    .children(h.text.typography({ fontSize: 17, color: tint }).children(label))

const Heading = <Msg>(h: NitroUi.H<Msg>, label: string) =>
  h.text
    .layout({ marginTop: 24 })
    .typography({ fontSize: 13, fontWeight: "semibold", color: Color.system.secondaryLabel })
    .children(label.toUpperCase())

const Line = <Msg>(h: NitroUi.H<Msg>, label: string) =>
  h.text.layout({ marginTop: 6 }).typography({ fontSize: 15 }).children(label)

const Note = <Msg>(h: NitroUi.H<Msg>, label: string) =>
  h.text.layout({ marginTop: 6 }).typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(label)

const describeStack = (stack: Stack.Stack<Route>) =>
  Stack.routes(stack).map((route) =>
    Route.match(route, {
      Home: () => "Home",
      Preset: ({ preset }) => `Preset(${preset})`,
      ModelDriven: () => "ModelDriven",
      Locked: () => "Locked",
      List: ({ expands }) => `List(${expands ? "expands" : "stays"})`,
      Form: () => "Form",
      Nested: ({ depth }) => `Nested(${depth})`
    })
  ).join(" › ")

export const SheetsDemo = NitroUi.component({
  name: "SheetsDemo",
  model: Model,
  message: Message
}).make({
  init: () => ({
    stack: Stack.make(Route.Home()),
    grabber: true,
    corner: "system",
    opensHigh: false,
    undimmed: false,
    detent: 0,
    detentLog: [],
    locked: true,
    dismissAttempts: 0,
    tapsBehind: 0,
    text: "",
    lastEvent: "none"
  }),
  update: {
    Opened: ($, { route }) => {
      const detent = openingDetent($.model, route)
      return $.evolve({
        stack: (stack) => Stack.push(stack, route),
        detent: () => detent,
        detentLog: () => [`opened at ${detent}`],
        // Each "can't be closed" sheet opens blocked, whatever the last one was set to.
        locked: () => true,
        dismissAttempts: () => 0
      })
    },
    WentBack: ($, { count }) =>
      $.evolve({
        stack: (stack) => Stack.pop(stack, count),
        lastEvent: () => `swiped closed (went back ${count})`
      }),
    TappedDone: ($) =>
      $.evolve({ stack: (stack) => Stack.pop(stack), lastEvent: () => "Done: popped from the model" }),
    ToggledGrabber: ($) => $.evolve({ grabber: (on) => !on }),
    CycledCorner: ($) =>
      $.evolve({ corner: (corner) => corner === "system" ? "square" : corner === "square" ? "round" : "system" }),
    ToggledInitial: ($) => $.evolve({ opensHigh: (high) => !high }),
    ToggledUndimmed: ($) => $.evolve({ undimmed: (on) => !on }),
    TappedBehind: ($) => $.evolve({ tapsBehind: (taps) => taps + 1 }),
    SelectedDetent: ($, { index }) =>
      $.evolve({ detent: () => index, detentLog: () => logDetent($.model, `button → ${index}`) }),
    DetentChanged: ($, { index }) =>
      $.evolve({ detent: () => index, detentLog: () => logDetent($.model, `drag → ${index}`) }),
    TriedToDismiss: ($) => $.evolve({ dismissAttempts: (n) => n + 1 }),
    ToggledLocked: ($) => $.evolve({ locked: (locked) => !locked }),
    Typed: ($, { text }) => $.evolve({ text: () => text })
  },
  view: (h, model) => {
    // Every sheet's shared options. The dynamic elevated background follows
    // dark mode and covers the safe-area padding too, so no strip shows.
    const sheet = (screen: ScreenElement<typeof Message.Type>, title: string, options: ScreenOptions = {}) =>
      screen
        .options({
          title,
          presentation: "modal",
          sheetGrabberVisible: model.grabber,
          sheetCornerRadius: cornerRadius[model.corner],
          background: Color.system.elevatedBackground,
          ...options
        })
        .on("sheetDetentChange", ({ index }) => Message.DetentChanged({ index }))

    const done = Button(h, "Done", Message.TappedDone())
    const detentStatus = [
      Line(h, `Detent (model): ${model.detent}`),
      Note(h, `Detent changes: ${model.detentLog.join(", ") || "none"}`)
    ]

    const home = h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 40 }).children(
        Line(h, `Last event: ${model.lastEvent}`),
        Line(h, `Taps behind the sheet: ${model.tapsBehind}`),
        Note(h, `Model stack: ${describeStack(model.stack)}`),
        Button(h, `Tap me (counts taps behind a sheet)`, Message.TappedBehind()),
        Heading(h, "Preset options"),
        Button(h, `Grabber: ${model.grabber ? "on" : "off"}`, Message.ToggledGrabber()),
        Button(h, `Corners: ${model.corner} (${cornerRadius[model.corner] ?? "default"})`, Message.CycledCorner()),
        Button(h, `Opens at: ${model.opensHigh ? "highest" : "lowest"} detent`, Message.ToggledInitial()),
        Button(
          h,
          `Behind: ${model.undimmed ? "undimmed at the lowest detent" : "always dimmed"}`,
          Message.ToggledUndimmed()
        ),
        Heading(h, "Detent presets"),
        ...Preset.literals.map((preset) =>
          Button(h, `${presets[preset].title} (${presets[preset].label})`, Message.Opened({ route: Route.Preset({ preset }) }))
        ),
        Heading(h, "Model-driven detent"),
        Button(h, "Open the model-driven sheet", Message.Opened({ route: Route.ModelDriven() })),
        Heading(h, "Dismissal"),
        Button(h, "Open a sheet that can't be closed", Message.Opened({ route: Route.Locked() })),
        Heading(h, "Content"),
        Button(h, "List: scrolling expands the sheet", Message.Opened({ route: Route.List({ expands: true }) })),
        Button(h, "List: scrolling stays in the list", Message.Opened({ route: Route.List({ expands: false }) })),
        Button(h, "Text field in a sheet", Message.Opened({ route: Route.Form() })),
        Button(h, "Sheet on a sheet", Message.Opened({ route: Route.Nested({ depth: 1 }) })),
        // Something to scroll, to check scrolling behind an undimmed sheet.
        Heading(h, "Filler to scroll"),
        ...Array.from({ length: 12 }, (_, i) => Note(h, `Row ${i + 1} of the screen behind`))
      )
    )

    const content = h.view.layout({ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16 })

    return Stack.view(h, model.stack, {
      onPop: (count) => Message.WentBack({ count }),
      screen: (screen, route) =>
        Route.match(route, {
          Home: () => screen.options({ headerShown: false }).children(home),
          Preset: ({ preset }) => {
            const { title, detents, label } = presets[preset]
            return sheet(screen, title, {
              sheetAllowedDetents: detents,
              sheetInitialDetentIndex: model.opensHigh ? "last" : 0,
              sheetLargestUndimmedDetentIndex: model.undimmed ? 0 : "none"
            }).children(
              // Doesn't flex: the fit-to-contents preset measures it.
              content.children(
                Line(h, `Detents: ${label}`),
                Line(h, `Opened at: ${model.opensHigh ? "highest" : "lowest"}`),
                Line(h, `Grabber: ${model.grabber ? "on" : "off"} · corners: ${model.corner}`),
                Line(h, `Behind: ${model.undimmed ? "undimmed at the lowest detent" : "dimmed"}`),
                ...detentStatus,
                Line(h, `Taps behind the sheet: ${model.tapsBehind}`),
                done
              )
            )
          },
          ModelDriven: () =>
            sheet(screen, "Model-driven", {
              sheetAllowedDetents: [0.25, 0.5, 1],
              sheetSelectedDetentIndex: model.detent
            }).children(
              content.children(
                Line(h, `Model detent: ${model.detent} (${detentNames[model.detent] ?? "?"})`),
                Note(h, `Detent changes: ${model.detentLog.join(", ") || "none"}`),
                Note(h, "Buttons set the model; dragging sends DetentChanged back."),
                Button(h, "Small (0.25)", Message.SelectedDetent({ index: 0 })),
                Button(h, "Medium (0.5)", Message.SelectedDetent({ index: 1 })),
                Button(h, "Large (1)", Message.SelectedDetent({ index: 2 })),
                done
              )
            ),
          Locked: () =>
            sheet(screen, "Can't dismiss", { sheetAllowedDetents: [0.5, 1], sheetDismissible: !model.locked })
              .on("sheetDismissAttempt", Message.TriedToDismiss())
              .children(
                content.children(
                  Line(h, `Closing by swipe, tap outside or Back: ${model.locked ? "blocked" : "allowed"}`),
                  Line(h, `Close attempts: ${model.dismissAttempts}`),
                  Note(
                    h,
                    model.dismissAttempts === 0
                      ? "Try to swipe it down."
                      : "You tried to close it, but it holds an unsaved draft. Use Done, or allow closing."
                  ),
                  Button(h, model.locked ? "Allow closing" : "Block closing", Message.ToggledLocked()),
                  done
                )
              ),
          List: ({ expands }) =>
            sheet(screen, expands ? "Scrolling expands" : "Scrolling stays", {
              sheetAllowedDetents: [0.5, 1],
              sheetExpandsWhenScrolledToEdge: expands
            }).children(
              h.view.layout({ flex: 1 }).children(
                content.children(
                  Line(h, `Scrolling expands the sheet: ${expands ? "yes" : "no"}`),
                  ...detentStatus,
                  done
                ),
                // Android: a sheet only follows a scroll view that scrolls nested.
                h.scrollView.layout({ flex: 1 }).scrollProps({ isNestedScrollingEnabled: true }).children(
                  h.view.layout({ paddingHorizontal: 20 }).children(
                    Array.from({ length: 40 }, (_, i) =>
                      h.text.layout({ paddingVertical: 10 }).typography({ fontSize: 17 }).children(`Row ${i + 1}`)
                    )
                  )
                )
              )
            ),
          Form: () =>
            sheet(screen, "Text field", { sheetAllowedDetents: "fitToContents" }).children(
              content.children(
                Note(h, "The keyboard should push this sheet up, keeping the field visible."),
                h.textInput
                  .layout({ marginTop: 12, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1 })
                  .style({ cornerRadius: 10, background: Color.system.secondaryBackground, borderColor: Color.system.separator })
                  .placeholder("Type something")
                  .value(model.text)
                  .on("change", ({ text }) => Message.Typed({ text })),
                Line(h, `You typed: ${model.text || "nothing yet"}`),
                done
              )
            ),
          Nested: ({ depth }) =>
            sheet(screen, `Sheet ${depth}`, { sheetAllowedDetents: [0.5, 1] }).children(
              content.children(
                Line(h, `Sheet depth: ${depth}`),
                Note(h, `Model stack: ${describeStack(model.stack)}`),
                Button(h, "Present another sheet", Message.Opened({ route: Route.Nested({ depth: depth + 1 }) })),
                done
              )
            )
        })
    })
  }
})
