// Bluetooth Low Energy as Commands and Subscriptions: the adapter state, the
// permission, a scan, connecting to a device, its services, reading standard
// characteristics, notifications, RSSI and MTU, and typed failures. Each
// result shows as text. The native side is Modules/Bluetooth.
//
// The iOS simulator has no Bluetooth, so it shows the state as `unsupported`
// and the failures; scanning and connecting need a real device (or an
// Android emulator with a virtual BLE device).
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Bluetooth from "../effect-ui-nitro/Bluetooth"
import * as Color from "../effect-ui-nitro/Color"
import * as NitroUi from "../effect-ui-nitro/NitroUi"

const FoundDevice = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  rssi: Schema.Number,
  services: Schema.String
})
type FoundDevice = typeof FoundDevice.Type

const BluetoothDemoMessage = UiSchema.TaggedEnum({
  ChangedState: { state: Bluetooth.AdapterState },
  ClickedGetState: {},
  ShowedState: { text: Schema.String },
  ClickedGetPermission: {},
  ClickedRequestPermission: {},
  ShowedPermission: { text: Schema.String },
  ClickedScan: {},
  ClickedFilter: {},
  Found: { device: Bluetooth.ScannedDevice },
  FailedScan: { reason: Schema.String },
  ClickedDevice: { id: Schema.String },
  Connected: { device: Bluetooth.ConnectedDevice },
  ShowedConnection: { text: Schema.String },
  ClickedDisconnect: {},
  Disconnected: { deviceId: Schema.String, reason: Schema.optional(Schema.String) },
  ClickedDiscover: {},
  ShowedServices: { text: Schema.String },
  ClickedRead: { label: Schema.String, serviceUUID: Schema.String, characteristicUUID: Schema.String },
  ShowedRead: { text: Schema.String },
  ClickedNotify: {},
  Notified: { value: Schema.Uint8Array },
  FailedNotify: { reason: Schema.String },
  ClickedRssi: {},
  ClickedMtu: {},
  ShowedLink: { text: Schema.String },
  ClickedUnknownDevice: {},
  ClickedReadDisconnected: {},
  ClickedBadUUID: {},
  ShowedFailure: { text: Schema.String }
})

type Msg = typeof BluetoothDemoMessage.Type

const filters = [
  { label: "all devices", serviceUUIDs: [] },
  { label: "Battery service (180F)", serviceUUIDs: [Bluetooth.StandardUUID.BatteryService] },
  { label: "Heart Rate service (180D)", serviceUUIDs: [Bluetooth.StandardUUID.HeartRateService] }
] as const

// A Battery Level notification needs a device whose battery level notifies; most do.
const battery = {
  serviceUUID: Bluetooth.StandardUUID.BatteryService,
  characteristicUUID: Bluetooth.StandardUUID.BatteryLevelCharacteristic
}

const describeError = (error: Bluetooth.BluetoothError) =>
  `${error._tag}${"status" in error && error.status !== undefined ? ` (status ${error.status})` : ""}: ${error.reason}`

const describePermission = ({ canAskAgain, status }: { readonly status: string; readonly canAskAgain: boolean }) =>
  `Permission: ${status}, can ask again: ${canAskAgain ? "yes" : "no"}`

const describeProperties = ({ properties: p }: Bluetooth.GattCharacteristic) =>
  [
    p.isReadable && "read",
    p.isWritableWithResponse && "write",
    p.isWritableWithoutResponse && "write-no-response",
    p.isNotifiable && "notify",
    p.isIndicatable && "indicate"
  ].filter(Boolean).join(",")

const describeServices = (services: ReadonlyArray<Bluetooth.GattService>) =>
  services.length === 0
    ? "No services."
    : [
      `${services.length} services:`,
      ...services.map((service) =>
        `${Bluetooth.shortUUID(service.uuid)}${service.isPrimary ? "" : " (secondary)"}: ${
          service.characteristics.map((c) => `${Bluetooth.shortUUID(c.uuid)} [${describeProperties(c)}]`).join(", ") ||
          "no characteristics"
        }`
      )
    ].join("\n")

/** Bytes as hex, and as text or a number when they look like one. */
const describeValue = (label: string, value: Uint8Array) => {
  const hex = value.length === 0 ? "(empty)" : Bluetooth.toHex(value, " ")
  if (label === "Battery Level" && value.length === 1) return `${label}: ${value[0]}% (0x${hex})`
  const text = Bluetooth.toUtf8(value)
  const printable = text.length > 0 && /^[\x20-\x7e -￿]*$/.test(text)
  return `${label}: ${printable ? `"${text}" ` : ""}(0x${hex}, ${value.length} bytes)`
}

const toFound = (device: Bluetooth.ScannedDevice): FoundDevice => ({
  id: device.id,
  name: device.name ?? "(no name)",
  rssi: device.rssi,
  services: device.serviceUUIDs.map(Bluetooth.shortUUID).join(", ")
})

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg) =>
  h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill })
    .on("press", onPress)
    .children(h.text.typography({ fontSize: 17, color: Color.system.blue }).children(label))

const DeviceRow = <Msg>(h: NitroUi.H<Msg>, device: FoundDevice, onPress: Msg) =>
  h.view
    .layout({ paddingVertical: 10, paddingHorizontal: 16, gap: 2 })
    .style({ cornerRadius: 12, background: Color.system.secondaryGroupedBackground })
    .on("press", onPress)
    .children(
      h.text.typography({ fontSize: 17, color: Color.system.blue }).children(`${device.name} · ${device.rssi} dBm`),
      h.text.typography({ fontSize: 12, color: Color.system.secondaryLabel }).children(
        device.services === "" ? device.id : `${device.id}\nservices: ${device.services}`
      )
    )

const Section = <Msg>(h: NitroUi.H<Msg>, title: string) =>
  h.text.layout({ marginTop: 8 }).typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(title)

const Body = <Msg>(h: NitroUi.H<Msg>, text: string) => h.text.typography({ fontSize: 15 }).children(text)

export const BluetoothDemo = NitroUi.component({
  name: "BluetoothDemo",
  model: Schema.Struct({
    liveState: Schema.String,
    state: Schema.String,
    permission: Schema.String,
    isScanning: Schema.Boolean,
    filter: Schema.Number,
    scan: Schema.String,
    devices: Schema.Array(FoundDevice),
    deviceId: Schema.NullOr(Schema.String),
    connection: Schema.String,
    services: Schema.String,
    read: Schema.String,
    isNotifying: Schema.Boolean,
    notifyCount: Schema.Number,
    notify: Schema.String,
    link: Schema.String,
    failure: Schema.String
  }),
  message: BluetoothDemoMessage
}).make({
  init: ($) =>
    $.set({
      liveState: "…",
      state: "",
      permission: "Checking…",
      isScanning: false,
      filter: 0,
      scan: "Off.",
      devices: [],
      deviceId: null,
      connection: "Not connected. Scan, then tap a device.",
      services: "",
      read: "",
      isNotifying: false,
      notifyCount: 0,
      notify: "Off.",
      link: "",
      failure: ""
    }).run(
      Bluetooth.GetPermissions.make().pipe(Command.match({
        onSuccess: (response) => BluetoothDemoMessage.ShowedPermission({ text: describePermission(response) }),
        onFailure: (error) => BluetoothDemoMessage.ShowedPermission({ text: describeError(error) })
      }))
    ),
  update: {
    ChangedState: ($, { state }) => $.evolve({ liveState: state }),
    ClickedGetState: ($) =>
      $.run(Bluetooth.GetState.make().pipe(Command.match({
        onSuccess: (state) => BluetoothDemoMessage.ShowedState({ text: `GetState: ${state}` }),
        onFailure: (error) => BluetoothDemoMessage.ShowedState({ text: describeError(error) })
      }))),
    ShowedState: ($, { text }) => $.evolve({ state: text }),
    ClickedGetPermission: ($) =>
      $.run(Bluetooth.GetPermissions.make().pipe(Command.match({
        onSuccess: (response) => BluetoothDemoMessage.ShowedPermission({ text: describePermission(response) }),
        onFailure: (error) => BluetoothDemoMessage.ShowedPermission({ text: describeError(error) })
      }))),
    ClickedRequestPermission: ($) =>
      $.run(Bluetooth.RequestPermissions.make().pipe(Command.match({
        onSuccess: (response) => BluetoothDemoMessage.ShowedPermission({ text: `Requested. ${describePermission(response)}` }),
        onFailure: (error) => BluetoothDemoMessage.ShowedPermission({ text: describeError(error) })
      }))),
    ShowedPermission: ($, { text }) => $.evolve({ permission: text }),
    ClickedScan: ($) =>
      $.evolve({
        isScanning: !$.model.isScanning,
        scan: $.model.isScanning ? `Stopped. ${$.model.devices.length} devices found.` : "Scanning…",
        devices: $.model.isScanning ? $.model.devices : []
      }),
    // A new filter is a new Subscription key: scanning restarts with it.
    ClickedFilter: ($) => $.evolve({ filter: ($.model.filter + 1) % filters.length, devices: [] }),
    Found: ($, { device }) => {
      const found = toFound(device)
      // Nearest first, at most 20.
      const devices = [found, ...$.model.devices.filter((d) => d.id !== found.id)]
        .sort((a, b) => b.rssi - a.rssi)
        .slice(0, 20)
      return $.evolve({ devices, scan: `Scanning… ${devices.length} devices.` })
    },
    // The Subscription has ended; turning it off lets the button start it again.
    FailedScan: ($, { reason }) => $.evolve({ isScanning: false, scan: reason }),
    ClickedDevice: ($, { id }) =>
      $.evolve({ connection: `Connecting to ${id}…`, services: "", read: "", link: "" }).run(
        Bluetooth.Connect.make({ deviceId: id, timeoutMs: 10_000 }).pipe(Command.match({
          onSuccess: (device) => BluetoothDemoMessage.Connected({ device }),
          onFailure: (error) => BluetoothDemoMessage.ShowedConnection({ text: describeError(error) })
        }))
      ),
    Connected: ($, { device }) =>
      $.evolve({
        deviceId: device.id,
        connection: `Connected: ${device.name ?? "(no name)"} (${device.id}), MTU ${device.mtu}`
      }),
    ShowedConnection: ($, { text }) => $.evolve({ connection: text }),
    ClickedDisconnect: ($) => {
      const deviceId = $.model.deviceId
      if (deviceId === null) return $.evolve({ connection: "Not connected." })
      return $.evolve({ connection: "Disconnecting…" }).run(
        Bluetooth.Disconnect.make({ deviceId }).pipe(Command.match({
          onSuccess: () => BluetoothDemoMessage.ShowedConnection({ text: `Disconnected from ${deviceId}.` }),
          onFailure: (error) => BluetoothDemoMessage.ShowedConnection({ text: describeError(error) })
        }))
      )
    },
    Disconnected: ($, { deviceId, reason }) =>
      $.evolve({
        deviceId: $.model.deviceId === deviceId ? null : $.model.deviceId,
        isNotifying: $.model.deviceId === deviceId ? false : $.model.isNotifying,
        link: `Disconnect event: ${deviceId}${reason === undefined ? " (the app asked)" : `, ${reason}`}`
      }),
    ClickedDiscover: ($) => {
      const deviceId = $.model.deviceId
      if (deviceId === null) return $.evolve({ services: "Connect to a device first." })
      return $.evolve({ services: "Discovering…" }).run(
        Bluetooth.DiscoverServices.make({ deviceId }).pipe(Command.match({
          onSuccess: (services) => BluetoothDemoMessage.ShowedServices({ text: describeServices(services) }),
          onFailure: (error) => BluetoothDemoMessage.ShowedServices({ text: describeError(error) })
        }))
      )
    },
    ShowedServices: ($, { text }) => $.evolve({ services: text }),
    ClickedRead: ($, { characteristicUUID, label, serviceUUID }) => {
      const deviceId = $.model.deviceId
      if (deviceId === null) return $.evolve({ read: "Connect to a device first." })
      return $.evolve({ read: `Reading ${label}…` }).run(
        Bluetooth.Read.make({ deviceId, serviceUUID, characteristicUUID }).pipe(Command.match({
          onSuccess: (value) => BluetoothDemoMessage.ShowedRead({ text: describeValue(label, value) }),
          onFailure: (error) => BluetoothDemoMessage.ShowedRead({ text: describeError(error) })
        }))
      )
    },
    ShowedRead: ($, { text }) => $.evolve({ read: text }),
    ClickedNotify: ($) =>
      $.model.deviceId === null
        ? $.evolve({ notify: "Connect to a device first." })
        : $.evolve({
          isNotifying: !$.model.isNotifying,
          notifyCount: 0,
          notify: $.model.isNotifying ? `Off. ${$.model.notifyCount} notifications.` : "Waiting for a Battery Level notification…"
        }),
    Notified: ($, { value }) =>
      $.evolve({
        notifyCount: $.model.notifyCount + 1,
        notify: `${$.model.notifyCount + 1} notifications. Latest ${describeValue("Battery Level", value)}`
      }),
    FailedNotify: ($, { reason }) => $.evolve({ isNotifying: false, notify: reason }),
    ClickedRssi: ($) => {
      const deviceId = $.model.deviceId
      if (deviceId === null) return $.evolve({ link: "Connect to a device first." })
      return $.run(Bluetooth.ReadRssi.make({ deviceId }).pipe(Command.match({
        onSuccess: (rssi) => BluetoothDemoMessage.ShowedLink({ text: `RSSI: ${rssi} dBm` }),
        onFailure: (error) => BluetoothDemoMessage.ShowedLink({ text: describeError(error) })
      })))
    },
    ClickedMtu: ($) => {
      const deviceId = $.model.deviceId
      if (deviceId === null) return $.evolve({ link: "Connect to a device first." })
      return $.run(Bluetooth.RequestMtu.make({ deviceId, mtu: 185 }).pipe(Command.match({
        onSuccess: (mtu) => BluetoothDemoMessage.ShowedLink({ text: `Asked for 185. MTU now: ${mtu}` }),
        onFailure: (error) => BluetoothDemoMessage.ShowedLink({ text: describeError(error) })
      })))
    },
    ShowedLink: ($, { text }) => $.evolve({ link: text }),
    // Not a device id on either platform: `BluetoothDeviceNotFound` once Bluetooth is on,
    // or why it can't try (`BluetoothUnsupported` on the iOS simulator).
    ClickedUnknownDevice: ($) =>
      $.run(Bluetooth.Connect.make({ deviceId: "not-a-device" }).pipe(Command.match({
        onSuccess: () => BluetoothDemoMessage.ShowedFailure({ text: "Connected to not-a-device?" }),
        onFailure: (error) => BluetoothDemoMessage.ShowedFailure({ text: `Connect: ${describeError(error)}` })
      }))),
    // Reading a device that isn't connected: `BluetoothDisconnected`, on any device.
    ClickedReadDisconnected: ($) =>
      $.run(Bluetooth.Read.make({ deviceId: "not-a-device", ...battery }).pipe(Command.match({
        onSuccess: () => BluetoothDemoMessage.ShowedFailure({ text: "Read a device that isn't connected?" }),
        onFailure: (error) => BluetoothDemoMessage.ShowedFailure({ text: `Read: ${describeError(error)}` })
      }))),
    // "zz" isn't a UUID: `BluetoothOperationFailed`, before anything is sent.
    ClickedBadUUID: ($) =>
      $.run(
        Bluetooth.Read.make({ deviceId: $.model.deviceId ?? "not-a-device", serviceUUID: "180f", characteristicUUID: "zz" })
          .pipe(Command.match({
            onSuccess: () => BluetoothDemoMessage.ShowedFailure({ text: "Read characteristic zz?" }),
            onFailure: (error) => BluetoothDemoMessage.ShowedFailure({ text: `Bad UUID: ${describeError(error)}` })
          }))
      ),
    ShowedFailure: ($, { text }) => $.evolve({ failure: text })
  },
  subscriptions: ({ model }) => [
    Bluetooth.onState((state) => BluetoothDemoMessage.ChangedState({ state })),
    Bluetooth.onDisconnect(({ deviceId, error }) =>
      BluetoothDemoMessage.Disconnected({ deviceId, reason: error === undefined ? undefined : describeError(error) })
    ),
    model.isScanning &&
    Bluetooth.scan<Msg>({
      serviceUUIDs: filters[model.filter]!.serviceUUIDs,
      onDevice: (device) => BluetoothDemoMessage.Found({ device }),
      onError: (error) => BluetoothDemoMessage.FailedScan({ reason: describeError(error) })
    }),
    model.isNotifying && model.deviceId !== null &&
    Bluetooth.onNotification<Msg>({
      deviceId: model.deviceId,
      ...battery,
      onValue: (value) => BluetoothDemoMessage.Notified({ value }),
      onError: (error) => BluetoothDemoMessage.FailedNotify({ reason: describeError(error) })
    })
  ],
  view: (h, model) =>
    h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "CoreBluetooth on iOS, BluetoothLeScanner and BluetoothGatt on Android. The iOS simulator has no Bluetooth: it shows the state, the permission and the failures. Scanning and connecting need a real device near a BLE peripheral (a heart-rate strap, earbuds, a watch, or nRF Connect advertising on another phone)."
        ),
        Section(h, "ADAPTER STATE"),
        Body(h, `Live: ${model.liveState}`),
        ...(model.state === "" ? [] : [Body(h, model.state)]),
        Button(h, "Get state", BluetoothDemoMessage.ClickedGetState()),
        Section(h, "PERMISSION"),
        Body(h, model.permission),
        Button(h, "Check permission", BluetoothDemoMessage.ClickedGetPermission()),
        Button(h, "Request permission", BluetoothDemoMessage.ClickedRequestPermission()),
        Section(h, "SCAN"),
        Body(h, model.scan),
        Button(h, `Filter: ${filters[model.filter]!.label} (tap to change)`, BluetoothDemoMessage.ClickedFilter()),
        Button(h, model.isScanning ? "Stop scanning" : "Start scanning", BluetoothDemoMessage.ClickedScan()),
        ...model.devices.map((device) => DeviceRow(h, device, BluetoothDemoMessage.ClickedDevice({ id: device.id }))),
        Section(h, "DEVICE"),
        Body(h, model.connection),
        Button(h, "Discover services", BluetoothDemoMessage.ClickedDiscover()),
        ...(model.services === "" ? [] : [Body(h, model.services)]),
        Button(
          h,
          "Read Device Name (1800/2A00)",
          BluetoothDemoMessage.ClickedRead({
            label: "Device Name",
            serviceUUID: Bluetooth.StandardUUID.GenericAccessService,
            characteristicUUID: Bluetooth.StandardUUID.DeviceNameCharacteristic
          })
        ),
        Button(h, "Read Battery Level (180F/2A19)", BluetoothDemoMessage.ClickedRead({ label: "Battery Level", ...battery })),
        Button(
          h,
          "Read Manufacturer Name (180A/2A29)",
          BluetoothDemoMessage.ClickedRead({
            label: "Manufacturer Name",
            serviceUUID: Bluetooth.StandardUUID.DeviceInformationService,
            characteristicUUID: Bluetooth.StandardUUID.ManufacturerNameCharacteristic
          })
        ),
        ...(model.read === "" ? [] : [Body(h, model.read)]),
        Body(h, `Battery Level notifications: ${model.notify}`),
        Button(h, model.isNotifying ? "Stop Battery Level notifications" : "Notify Battery Level", BluetoothDemoMessage.ClickedNotify()),
        Button(h, "Read RSSI", BluetoothDemoMessage.ClickedRssi()),
        Button(h, "Request MTU 185", BluetoothDemoMessage.ClickedMtu()),
        ...(model.link === "" ? [] : [Body(h, model.link)]),
        Button(h, "Disconnect", BluetoothDemoMessage.ClickedDisconnect()),
        Section(h, "FAILURES"),
        ...(model.failure === "" ? [] : [Body(h, model.failure)]),
        Button(h, "Connect to \"not-a-device\" (fails)", BluetoothDemoMessage.ClickedUnknownDevice()),
        Button(h, "Read without connecting (fails)", BluetoothDemoMessage.ClickedReadDisconnected()),
        Button(h, "Read characteristic \"zz\" (fails)", BluetoothDemoMessage.ClickedBadUUID())
      )
    )
})
