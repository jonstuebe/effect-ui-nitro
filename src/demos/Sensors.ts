// The motion sensors as Subscriptions: each sensor runs while its toggle is
// on and stops when it's off. Readings, how often they arrive, and each
// failure show as text. The native side is Modules/Sensors.
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import * as Sensors from "../effect-ui-nitro/Sensors"

const SensorState = Schema.Struct({
  availability: Schema.Literals(["checking", "available", "unavailable"]),
  isOn: Schema.Boolean,
  reading: Schema.String,
  count: Schema.Number,
  // For the rate: the gaps between readings while the sensor was running,
  // and how many there were. A gap long enough to be a pause (the app was in
  // the background) is left out of both.
  runningSeconds: Schema.Number,
  runningGaps: Schema.Number,
  lastTimestamp: Schema.Number,
  error: Schema.String
})
type SensorState = typeof SensorState.Type

const SensorsDemoMessage = UiSchema.TaggedEnum({
  CheckedAvailability: { sensor: Sensors.SensorType, available: Schema.Boolean },
  ClickedToggle: { sensor: Sensors.SensorType },
  ClickedInterval: {},
  ClickedInvalidInterval: {},
  Read: { sensor: Sensors.SensorType, reading: Schema.String, timestamp: Schema.Number },
  FailedSensor: { sensor: Sensors.SensorType, reason: Schema.String },
  FailedInvalidInterval: { reason: Schema.String },
  ClickedGetPermission: {},
  ClickedRequestPermission: {},
  ShowedPermission: { text: Schema.String }
})

type Msg = typeof SensorsDemoMessage.Type

const sensors = Sensors.SensorType.literals
const titles: { readonly [K in Sensors.SensorType]: string } = {
  accelerometer: "Accelerometer (g)",
  gyroscope: "Gyroscope (rad/s)",
  magnetometer: "Magnetometer (µT)",
  barometer: "Barometer",
  "device-motion": "Device motion"
}
const intervals = [100, 1000, 20] as const

const initialSensor: SensorState = {
  availability: "checking",
  isOn: false,
  reading: "",
  count: 0,
  runningSeconds: 0,
  runningGaps: 0,
  lastTimestamp: 0,
  error: ""
}

/** A gap between readings longer than this was a pause, not the sensor running slowly. */
const pauseSeconds = (intervalMs: number) => Math.max(1, (5 * intervalMs) / 1000)

const n = (value: number, digits = 2) => (value >= 0 ? " " : "") + value.toFixed(digits)
const xyz = ({ x, y, z }: Sensors.Vector3) => `x ${n(x)}  y ${n(y)}  z ${n(z)}`
const degrees = (radians: number) => (radians * 180) / Math.PI
const angles = ({ alpha, beta, gamma }: Sensors.Rotation, toDegrees: (value: number) => number) =>
  `α ${n(toDegrees(alpha), 0)}°  β ${n(toDegrees(beta), 0)}°  γ ${n(toDegrees(gamma), 0)}°`

const describeError = (error: Sensors.SensorError) =>
  error._tag === "SensorUnavailable" ? "Unavailable on this device" : `Failed: ${error.reason}`

// Each sensor's Subscription, turning readings into one line of text each.
const subscribe = (sensor: Sensors.SensorType, intervalMs: number) => {
  const onError = (error: Sensors.SensorError): Msg => SensorsDemoMessage.FailedSensor({ sensor, reason: describeError(error) })
  const read = (reading: string, timestamp: number): Msg => SensorsDemoMessage.Read({ sensor, reading, timestamp })
  switch (sensor) {
    case "accelerometer":
      return Sensors.onAccelerometer({ intervalMs, onError, onReading: (r) => read(xyz(r), r.timestamp) })
    case "gyroscope":
      return Sensors.onGyroscope({ intervalMs, onError, onReading: (r) => read(xyz(r), r.timestamp) })
    case "magnetometer":
      return Sensors.onMagnetometer({ intervalMs, onError, onReading: (r) => read(xyz(r), r.timestamp) })
    case "barometer":
      return Sensors.onBarometer({
        intervalMs,
        onError,
        onReading: (r) => read(`${r.pressure.toFixed(1)} hPa, altitude ${n(r.relativeAltitude)} m`, r.timestamp)
      })
    case "device-motion":
      return Sensors.onDeviceMotion({
        intervalMs,
        onError,
        onReading: (r) =>
          read(
            [
              `rotation  ${angles(r.rotation, degrees)}`,
              `rate      ${angles(r.rotationRate, (value) => value)}/s`,
              `gravity   ${xyz(r.gravity)} m/s²`,
              `user acc. ${xyz(r.acceleration)} m/s²`
            ].join("\n"),
            r.timestamp
          )
      })
  }
}

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg) =>
  h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill })
    .on("press", onPress)
    .children(h.text.typography({ fontSize: 17, color: Color.system.blue }).children(label))

const Section = <Msg>(h: NitroUi.H<Msg>, title: string) =>
  h.text.layout({ marginTop: 8 }).typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(title)

const status = (state: SensorState): string => {
  if (state.error !== "") return state.error
  if (state.availability === "checking") return "Checking…"
  if (state.availability === "unavailable") return "Unavailable on this device"
  if (!state.isOn) return state.count === 0 ? "Available. Off." : `Off. ${state.count} readings.`
  if (state.count === 0) return "Waiting for the first reading…"
  // Readings per second from the sensor's own timestamps, to check the interval.
  const rate = state.runningGaps > 0 && state.runningSeconds > 0
    ? ` (${(state.runningGaps / state.runningSeconds).toFixed(1)} per second)`
    : ""
  return `On. ${state.count} readings${rate}.`
}

export const SensorsDemo = NitroUi.component({
  name: "SensorsDemo",
  model: Schema.Struct({
    intervalMs: Schema.Number,
    permission: Schema.String,
    invalidIntervalResult: Schema.String,
    isTryingInvalidInterval: Schema.Boolean,
    accelerometer: SensorState,
    gyroscope: SensorState,
    magnetometer: SensorState,
    barometer: SensorState,
    "device-motion": SensorState
  }),
  message: SensorsDemoMessage
}).make({
  init: ($) =>
    $.set({
      intervalMs: intervals[0],
      permission: "Not checked yet.",
      invalidIntervalResult: "",
      isTryingInvalidInterval: false,
      accelerometer: initialSensor,
      gyroscope: initialSensor,
      magnetometer: initialSensor,
      barometer: initialSensor,
      "device-motion": initialSensor
    }).run(
      ...sensors.map((sensor) =>
        Sensors.IsAvailable.make({ sensor }).pipe(
          Command.map((available) => SensorsDemoMessage.CheckedAvailability({ sensor, available }))
        )
      )
    ),
  update: {
    CheckedAvailability: ($, { available, sensor }) =>
      $.evolve({ [sensor]: { ...$.model[sensor], availability: available ? "available" : "unavailable" } }),
    // Turning a sensor on starts afresh: a new count, and any error cleared.
    ClickedToggle: ($, { sensor }) => {
      const state = $.model[sensor]
      return $.evolve({
        [sensor]: state.isOn
          ? { ...state, isOn: false }
          : { ...state, isOn: true, count: 0, reading: "", error: "", runningSeconds: 0, runningGaps: 0, lastTimestamp: 0 }
      })
    },
    // Changing the interval changes each Subscription's key, so running sensors restart at the new one.
    ClickedInterval: ($) => {
      const next = intervals[(intervals.indexOf($.model.intervalMs as (typeof intervals)[number]) + 1) % intervals.length]!
      const restart = (state: SensorState): SensorState =>
        state.isOn ? { ...state, count: 0, runningSeconds: 0, runningGaps: 0, lastTimestamp: 0 } : state
      return $.evolve({
        intervalMs: next,
        accelerometer: restart,
        gyroscope: restart,
        magnetometer: restart,
        barometer: restart,
        "device-motion": restart
      })
    },
    ClickedInvalidInterval: ($) => $.evolve({ isTryingInvalidInterval: true, invalidIntervalResult: "Starting…" }),
    Read: ($, { reading, sensor, timestamp }) => {
      const state = $.model[sensor]
      const gap = timestamp - state.lastTimestamp
      // Sensors pause while the app is in the background, so the first reading
      // after coming back follows a long gap. Leave it out, so the rate is
      // readings per second of running time.
      const isRunningGap = state.count > 0 && gap > 0 && gap <= pauseSeconds($.model.intervalMs)
      return $.evolve({
        [sensor]: {
          ...state,
          reading,
          count: state.count + 1,
          runningSeconds: state.runningSeconds + (isRunningGap ? gap : 0),
          runningGaps: state.runningGaps + (isRunningGap ? 1 : 0),
          lastTimestamp: timestamp
        }
      })
    },
    // The Subscription has ended; turning it off lets the toggle start it again.
    FailedSensor: ($, { reason, sensor }) => $.evolve({ [sensor]: { ...$.model[sensor], isOn: false, error: reason } }),
    FailedInvalidInterval: ($, { reason }) =>
      $.evolve({ isTryingInvalidInterval: false, invalidIntervalResult: reason }),
    ClickedGetPermission: ($) =>
      $.run(Sensors.GetPermissions.make().pipe(Command.match({
        onSuccess: ({ canAskAgain, status }) =>
          SensorsDemoMessage.ShowedPermission({ text: `Permission: ${status}, can ask again: ${canAskAgain ? "yes" : "no"}` }),
        onFailure: ({ reason }) => SensorsDemoMessage.ShowedPermission({ text: `Failed: ${reason}` })
      }))),
    ClickedRequestPermission: ($) =>
      $.run(Sensors.RequestPermissions.make().pipe(Command.match({
        onSuccess: ({ canAskAgain, status }) =>
          SensorsDemoMessage.ShowedPermission({
            text: `Requested. Permission: ${status}, can ask again: ${canAskAgain ? "yes" : "no"}`
          }),
        onFailure: ({ reason }) => SensorsDemoMessage.ShowedPermission({ text: `Failed: ${reason}` })
      }))),
    ShowedPermission: ($, { text }) => $.evolve({ permission: text })
  },
  subscriptions: ({ model }) => [
    ...sensors.map((sensor) => model[sensor].isOn && subscribe(sensor, model.intervalMs)),
    // The typed failure: an interval that isn't a number fails before any sensor starts.
    model.isTryingInvalidInterval &&
    Sensors.onGyroscope({
      intervalMs: Number.NaN,
      onReading: () => SensorsDemoMessage.FailedInvalidInterval({ reason: "Started with an invalid interval?" }),
      onError: (error) => SensorsDemoMessage.FailedInvalidInterval({ reason: `${error._tag}: ${describeError(error)}` })
    })
  ],
  view: (h, model) =>
    h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "CoreMotion on iOS, SensorManager on Android. Each sensor runs only while it's on. The iOS simulator has no motion sensors; the Android emulator's come from Extended Controls › Virtual sensors."
        ),
        Button(h, `Interval: ${model.intervalMs} ms (tap to change)`, SensorsDemoMessage.ClickedInterval()),
        ...sensors.flatMap((sensor) => {
          const state = model[sensor]
          return [
            Section(h, titles[sensor].toUpperCase()),
            h.text.typography({ fontSize: 15 }).children(status(state)),
            ...(state.reading === ""
              ? []
              : [h.text.typography({ fontSize: 15 }).children(state.reading)]),
            ...(state.availability === "unavailable"
              ? []
              : [Button(h, state.isOn ? `Stop ${sensor}` : `Start ${sensor}`, SensorsDemoMessage.ClickedToggle({ sensor }))])
          ]
        }),
        Section(h, "MOTION & FITNESS PERMISSION (IOS BAROMETER)"),
        h.text.typography({ fontSize: 15 }).children(model.permission),
        Button(h, "Check permission", SensorsDemoMessage.ClickedGetPermission()),
        Button(h, "Request permission", SensorsDemoMessage.ClickedRequestPermission()),
        Section(h, "FAILURE"),
        ...(model.invalidIntervalResult === "" ? [] : [h.text.typography({ fontSize: 15 }).children(model.invalidIntervalResult)]),
        Button(h, "Start with an invalid interval (fails)", SensorsDemoMessage.ClickedInvalidInterval())
      )
    )
})
