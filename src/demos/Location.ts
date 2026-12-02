// Location as Commands and Subscriptions: the permission, one fix at a
// chosen accuracy, the last known fix, watching position and heading, and
// reverse geocoding. Each result and each typed failure shows as text. The
// native side is Modules/Location.
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import * as Location from "../effect-ui-nitro/Location"
import * as NitroUi from "../effect-ui-nitro/NitroUi"

const LocationDemoMessage = UiSchema.TaggedEnum({
  ClickedGetPermission: {},
  ClickedRequestPermission: {},
  ShowedPermission: { text: Schema.String },
  ClickedServices: {},
  ShowedServices: { text: Schema.String },
  ClickedAccuracy: {},
  ClickedCurrent: {},
  ClickedTimeout: {},
  ClickedInvalidTimeout: {},
  ShowedCurrent: { text: Schema.String },
  GotCurrent: { location: Location.LocationObject },
  ClickedLastKnown: { maxAgeMs: Schema.optional(Schema.Number) },
  ShowedLastKnown: { text: Schema.String },
  ClickedWatch: {},
  ClickedWatchOptions: {},
  Moved: { location: Location.LocationObject },
  FailedWatch: { reason: Schema.String },
  ClickedHeading: {},
  Turned: { heading: Location.HeadingObject },
  FailedHeading: { reason: Schema.String },
  ClickedGeocode: {},
  ClickedInvalidGeocode: {},
  ShowedGeocode: { text: Schema.String }
})

type Msg = typeof LocationDemoMessage.Type

const accuracies = Location.Accuracy.literals
const watchOptions = [
  { timeIntervalMs: 1000, distanceInterval: 0 },
  { timeIntervalMs: 5000, distanceInterval: 0 },
  { timeIntervalMs: 1000, distanceInterval: 50 }
] as const
// Where reverse geocoding looks before the demo has a fix: Apple Park.
const fallbackCoordinate = { latitude: 37.3349, longitude: -122.009 }

const pad = (value: number) => String(value).padStart(2, "0")
const clock = (ms: number) => {
  const date = new Date(ms)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}
const metres = (value: number | undefined) => (value === undefined ? "–" : `${value.toFixed(0)} m`)

const describeLocation = ({ coords, mocked, timestamp }: Location.LocationObject) =>
  [
    `${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)} ±${metres(coords.accuracy)}`,
    `altitude ${metres(coords.altitude)} · speed ${coords.speed === undefined ? "–" : `${coords.speed.toFixed(1)} m/s`} · course ${
      coords.heading === undefined ? "–" : `${coords.heading.toFixed(0)}°`
    }`,
    `at ${clock(timestamp)}${mocked ? " (mocked)" : ""}`
  ].join("\n")

const describeError = (error: Location.LocationError) => `${error._tag}: ${error.reason}`

const describeAddress = (address: Location.GeocodedAddress) =>
  address.formattedAddress ??
    [address.name, address.city, address.region, address.postalCode, address.country].filter((part) => part !== undefined)
      .join(", ")

const showCurrent = (text: string): Msg => LocationDemoMessage.ShowedCurrent({ text })

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg) =>
  h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill })
    .on("press", onPress)
    .children(h.text.typography({ fontSize: 17, color: Color.system.blue }).children(label))

const Section = <Msg>(h: NitroUi.H<Msg>, title: string) =>
  h.text.layout({ marginTop: 8 }).typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(title)

const Body = <Msg>(h: NitroUi.H<Msg>, text: string) => h.text.typography({ fontSize: 15 }).children(text)

export const LocationDemo = NitroUi.component({
  name: "LocationDemo",
  model: Schema.Struct({
    permission: Schema.String,
    services: Schema.String,
    accuracy: Location.Accuracy,
    current: Schema.String,
    lastFix: Schema.NullOr(Location.LocationObject),
    lastKnown: Schema.String,
    isWatching: Schema.Boolean,
    watchOption: Schema.Number,
    watchCount: Schema.Number,
    watch: Schema.String,
    isHeading: Schema.Boolean,
    heading: Schema.String,
    geocode: Schema.String
  }),
  message: LocationDemoMessage
}).make({
  init: ($) =>
    $.set({
      permission: "Checking…",
      services: "Not checked yet.",
      accuracy: "balanced",
      current: "",
      lastFix: null,
      lastKnown: "",
      isWatching: false,
      watchOption: 0,
      watchCount: 0,
      watch: "Off.",
      isHeading: false,
      heading: "Off.",
      geocode: ""
    }).run(
      Location.GetForegroundPermissions.make().pipe(Command.match({
        onSuccess: ({ canAskAgain, status }) =>
          LocationDemoMessage.ShowedPermission({ text: `Permission: ${status}, can ask again: ${canAskAgain ? "yes" : "no"}` }),
        onFailure: ({ reason }) => LocationDemoMessage.ShowedPermission({ text: `Failed: ${reason}` })
      }))
    ),
  update: {
    ClickedGetPermission: ($) =>
      $.run(Location.GetForegroundPermissions.make().pipe(Command.match({
        onSuccess: ({ canAskAgain, status }) =>
          LocationDemoMessage.ShowedPermission({ text: `Permission: ${status}, can ask again: ${canAskAgain ? "yes" : "no"}` }),
        onFailure: ({ reason }) => LocationDemoMessage.ShowedPermission({ text: `Failed: ${reason}` })
      }))),
    ClickedRequestPermission: ($) =>
      $.run(Location.RequestForegroundPermissions.make().pipe(Command.match({
        onSuccess: ({ canAskAgain, status }) =>
          LocationDemoMessage.ShowedPermission({
            text: `Requested. Permission: ${status}, can ask again: ${canAskAgain ? "yes" : "no"}`
          }),
        onFailure: ({ reason }) => LocationDemoMessage.ShowedPermission({ text: `Failed: ${reason}` })
      }))),
    ShowedPermission: ($, { text }) => $.evolve({ permission: text }),
    ClickedServices: ($) =>
      $.run(Location.HasServicesEnabled.make().pipe(
        Command.map((enabled) => LocationDemoMessage.ShowedServices({ text: `Location services: ${enabled ? "on" : "off"}` }))
      )),
    ShowedServices: ($, { text }) => $.evolve({ services: text }),
    ClickedAccuracy: ($) =>
      $.evolve({ accuracy: accuracies[(accuracies.indexOf($.model.accuracy) + 1) % accuracies.length]! }),
    ClickedCurrent: ($) =>
      $.evolve({ current: "Getting a fix…" }).run(
        Location.GetCurrentPosition.make({ accuracy: $.model.accuracy, timeoutMs: 20_000 }).pipe(Command.match({
          onSuccess: (location) => LocationDemoMessage.GotCurrent({ location }),
          onFailure: (error) => showCurrent(describeError(error))
        }))
      ),
    // A 1 ms timeout at the best accuracy, which takes far longer: `LocationTimeout`.
    ClickedTimeout: ($) =>
      $.evolve({ current: "Getting a fix with a 1 ms timeout…" }).run(
        Location.GetCurrentPosition.make({ accuracy: "best-for-navigation", timeoutMs: 1 }).pipe(Command.match({
          onSuccess: (location) => showCurrent(`Arrived within 1 ms?\n${describeLocation(location)}`),
          onFailure: (error) => showCurrent(describeError(error))
        }))
      ),
    // A negative timeout fails before asking for a fix: `LocationFailed`.
    ClickedInvalidTimeout: ($) =>
      $.run(
        Location.GetCurrentPosition.make({ timeoutMs: -1 }).pipe(Command.match({
          onSuccess: () => showCurrent("A negative timeout worked?"),
          onFailure: (error) => showCurrent(describeError(error))
        }))
      ),
    ShowedCurrent: ($, { text }) => $.evolve({ current: text }),
    GotCurrent: ($, { location }) => $.evolve({ current: describeLocation(location), lastFix: location }),
    ClickedLastKnown: ($, { maxAgeMs }) =>
      $.run(
        Location.GetLastKnownPosition.make({ maxAgeMs }).pipe(Command.match({
          onSuccess: (location) =>
            LocationDemoMessage.ShowedLastKnown({
              text: location === null
                ? `None${maxAgeMs === undefined ? "" : ` within ${maxAgeMs / 1000} s`}.`
                : describeLocation(location)
            }),
          onFailure: (error) => LocationDemoMessage.ShowedLastKnown({ text: describeError(error) })
        }))
      ),
    ShowedLastKnown: ($, { text }) => $.evolve({ lastKnown: text }),
    ClickedWatch: ($) =>
      $.evolve({
        isWatching: !$.model.isWatching,
        watchCount: 0,
        watch: $.model.isWatching ? `Off. ${$.model.watchCount} fixes.` : "Waiting for the first fix…"
      }),
    // Different options are a new Subscription key, so watching restarts with them.
    ClickedWatchOptions: ($) =>
      $.evolve({ watchOption: ($.model.watchOption + 1) % watchOptions.length, watchCount: 0 }),
    Moved: ($, { location }) =>
      $.evolve({
        watchCount: $.model.watchCount + 1,
        watch: `${$.model.watchCount + 1} fixes. Latest:\n${describeLocation(location)}`,
        lastFix: location
      }),
    // The Subscription has ended; turning it off lets the button start it again.
    FailedWatch: ($, { reason }) => $.evolve({ isWatching: false, watch: reason }),
    ClickedHeading: ($) => $.evolve({ isHeading: !$.model.isHeading, heading: $.model.isHeading ? "Off." : "Waiting…" }),
    Turned: ($, { heading }) =>
      $.evolve({
        heading: `Magnetic ${heading.magHeading.toFixed(0)}°, true ${
          heading.trueHeading === undefined ? "– (no fix yet)" : `${heading.trueHeading.toFixed(0)}°`
        }, accuracy ${heading.accuracy}`
      }),
    FailedHeading: ($, { reason }) => $.evolve({ isHeading: false, heading: reason }),
    ClickedGeocode: ($) => {
      const coordinate = $.model.lastFix?.coords ?? fallbackCoordinate
      return $.evolve({ geocode: `Looking up ${coordinate.latitude.toFixed(4)}, ${coordinate.longitude.toFixed(4)}…` }).run(
        Location.ReverseGeocode.make({ latitude: coordinate.latitude, longitude: coordinate.longitude }).pipe(
          Command.match({
            onSuccess: (addresses) =>
              LocationDemoMessage.ShowedGeocode({
                text: addresses.length === 0
                  ? "No address there."
                  : `${addresses.length} found. First:\n${describeAddress(addresses[0]!)}`
              }),
            onFailure: (error) => LocationDemoMessage.ShowedGeocode({ text: describeError(error) })
          })
        )
      )
    },
    // Latitude 100 doesn't exist: `LocationFailed`.
    ClickedInvalidGeocode: ($) =>
      $.run(
        Location.ReverseGeocode.make({ latitude: 100, longitude: 0 }).pipe(Command.match({
          onSuccess: () => LocationDemoMessage.ShowedGeocode({ text: "Latitude 100 worked?" }),
          onFailure: (error) => LocationDemoMessage.ShowedGeocode({ text: describeError(error) })
        }))
      ),
    ShowedGeocode: ($, { text }) => $.evolve({ geocode: text })
  },
  subscriptions: ({ model }) => [
    model.isWatching &&
    Location.onPosition<Msg>({
      accuracy: model.accuracy,
      ...watchOptions[model.watchOption]!,
      onPosition: (location) => LocationDemoMessage.Moved({ location }),
      onError: (error) => LocationDemoMessage.FailedWatch({ reason: describeError(error) })
    }),
    model.isHeading &&
    Location.onHeading<Msg>({
      onHeading: (heading) => LocationDemoMessage.Turned({ heading }),
      onError: (error) => LocationDemoMessage.FailedHeading({ reason: describeError(error) })
    })
  ],
  view: (h, model) => {
    const option = watchOptions[model.watchOption]!
    return h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "Core Location on iOS, LocationManager on Android. Set the simulator's location with `xcrun simctl location booted set 37.3349,-122.009`, or the emulator's with `adb emu geo fix -122.009 37.3349`."
        ),
        Section(h, "PERMISSION"),
        Body(h, model.permission),
        Button(h, "Check permission", LocationDemoMessage.ClickedGetPermission()),
        Button(h, "Request permission", LocationDemoMessage.ClickedRequestPermission()),
        Section(h, "LOCATION SERVICES"),
        Body(h, model.services),
        Button(h, "Check location services", LocationDemoMessage.ClickedServices()),
        Section(h, "CURRENT POSITION"),
        Button(h, `Accuracy: ${model.accuracy} (tap to change)`, LocationDemoMessage.ClickedAccuracy()),
        ...(model.current === "" ? [] : [Body(h, model.current)]),
        Button(h, "Get current position", LocationDemoMessage.ClickedCurrent()),
        Button(h, "Get with a 1 ms timeout (times out)", LocationDemoMessage.ClickedTimeout()),
        Button(h, "Get with a negative timeout (fails)", LocationDemoMessage.ClickedInvalidTimeout()),
        Section(h, "LAST KNOWN POSITION"),
        ...(model.lastKnown === "" ? [] : [Body(h, model.lastKnown)]),
        Button(h, "Get last known position", LocationDemoMessage.ClickedLastKnown({})),
        Button(h, "Get last known, at most 1 s old", LocationDemoMessage.ClickedLastKnown({ maxAgeMs: 1000 })),
        Section(h, "WATCH POSITION"),
        Body(h, model.watch),
        Button(
          h,
          `Every ${option.timeIntervalMs / 1000} s, ${option.distanceInterval} m (tap to change)`,
          LocationDemoMessage.ClickedWatchOptions()
        ),
        Button(h, model.isWatching ? "Stop watching" : "Start watching", LocationDemoMessage.ClickedWatch()),
        Section(h, "HEADING"),
        Body(h, model.heading),
        Button(h, model.isHeading ? "Stop heading" : "Start heading", LocationDemoMessage.ClickedHeading()),
        Section(h, "REVERSE GEOCODE"),
        ...(model.geocode === "" ? [] : [Body(h, model.geocode)]),
        Button(
          h,
          model.lastFix === null ? "Reverse geocode Apple Park" : "Reverse geocode the last fix",
          LocationDemoMessage.ClickedGeocode()
        ),
        Button(h, "Reverse geocode latitude 100 (fails)", LocationDemoMessage.ClickedInvalidGeocode())
      )
    )
  }
})
