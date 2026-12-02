// Bluetooth Low Energy (central role) as Effect UI Commands and
// Subscriptions. nitro-ui 0.3.0 has no Bluetooth API and Expo has no package
// for it, so the native side is the app-local module in Modules/Bluetooth:
// CoreBluetooth on iOS, BluetoothLeScanner and BluetoothGatt on Android. The
// API follows react-native-ble-plx, trimmed to a core.
//
// One-shot actions are Commands: the state and permission, connecting,
// discovering services, reads, writes, the MTU and RSSI. Streams are
// Subscriptions that run while a component asks for them: the adapter state,
// a scan, a characteristic's notifications and disconnects. Devices are
// addressed by the id a scan reports. Values cross as bytes (`Uint8Array`);
// `toHex`, `toUtf8`, `fromBase64` and friends convert them.
import { Command, Subscription } from "@effect/ui"
import { Bluetooth as NativeBluetooth, type ListenerSubscription, type ScannedDevice as NativeScannedDevice } from "app-bluetooth"
import { Effect, Layer, Queue, Result, Schema, Stream } from "effect"
import { fromNative as permissionFromNative, PermissionResponse } from "./Permission"

// Values

/**
 * The adapter's state, as CoreBluetooth names it. `unknown` is also what iOS
 * reports before the permission has been asked for, since asking for the
 * state is what shows the prompt. `unauthorized` is iOS only: Android reports
 * the permission through `GetPermissions`. `resetting` is turning on or off.
 */
export const AdapterState = Schema.Literals(["unknown", "unsupported", "unauthorized", "poweredOff", "poweredOn", "resetting"])
export type AdapterState = typeof AdapterState.Type

/** A device a scan heard advertising. */
export const ScannedDevice = Schema.Struct({
  /** The peripheral's UUID on iOS (stable for this app only), its MAC address on Android. */
  id: Schema.String,
  /** The advertised local name, or the name the system has cached. */
  name: Schema.optional(Schema.String),
  /** Signal strength in dBm. */
  rssi: Schema.Number,
  /** Advertised service UUIDs, full lowercase 128-bit. */
  serviceUUIDs: Schema.Array(Schema.String),
  /** Manufacturer data: the 16-bit company ID (little-endian), then the payload. */
  manufacturerData: Schema.optional(Schema.Uint8Array),
  isConnectable: Schema.optional(Schema.Boolean)
})
export type ScannedDevice = typeof ScannedDevice.Type

/** A connected device. */
export const ConnectedDevice = Schema.Struct({
  id: Schema.String,
  name: Schema.optional(Schema.String),
  /** The ATT MTU in bytes: a write without response carries 3 fewer. 23 until negotiated. */
  mtu: Schema.Number
})
export type ConnectedDevice = typeof ConnectedDevice.Type

export const CharacteristicProperties = Schema.Struct({
  isReadable: Schema.Boolean,
  isWritableWithResponse: Schema.Boolean,
  isWritableWithoutResponse: Schema.Boolean,
  isNotifiable: Schema.Boolean,
  isIndicatable: Schema.Boolean
})
export type CharacteristicProperties = typeof CharacteristicProperties.Type

export const GattCharacteristic = Schema.Struct({
  /** Full lowercase 128-bit. */
  uuid: Schema.String,
  properties: CharacteristicProperties
})
export type GattCharacteristic = typeof GattCharacteristic.Type

export const GattService = Schema.Struct({
  /** Full lowercase 128-bit. */
  uuid: Schema.String,
  isPrimary: Schema.Boolean,
  characteristics: Schema.Array(GattCharacteristic)
})
export type GattService = typeof GattService.Type

/** Where a characteristic lives. UUIDs may be short (`"2a19"`, `"0x2A19"`) or full. */
export const CharacteristicAddress = {
  deviceId: Schema.String,
  serviceUUID: Schema.String,
  characteristicUUID: Schema.String
}

// UUIDs

const baseSuffix = "-0000-1000-8000-00805f9b34fb"

/**
 * The full lowercase 128-bit form of a UUID: Bluetooth SIG short forms such
 * as `"180F"`, `"0x2a19"` or `"0000180f"` expand onto the Bluetooth base
 * UUID. Anything else is lowercased as is; the native module rejects what
 * isn't a UUID with `BluetoothOperationFailed`.
 */
export const fullUUID = (uuid: string): string => {
  const value = uuid.trim().toLowerCase().replace(/^0x/, "")
  if (/^[0-9a-f]{4}$/.test(value)) return `0000${value}${baseSuffix}`
  if (/^[0-9a-f]{8}$/.test(value)) return `${value}${baseSuffix}`
  return value
}

/** The short form of a Bluetooth SIG UUID (`"2a19"`), or the full UUID for any other. */
export const shortUUID = (uuid: string): string => {
  const full = fullUUID(uuid)
  return full.startsWith("0000") && full.endsWith(baseSuffix) ? full.slice(4, 8) : full
}

/** A few standard services and characteristics, as short UUIDs. */
export const StandardUUID = {
  GenericAccessService: "1800",
  DeviceNameCharacteristic: "2a00",
  BatteryService: "180f",
  BatteryLevelCharacteristic: "2a19",
  DeviceInformationService: "180a",
  ManufacturerNameCharacteristic: "2a29",
  ModelNumberCharacteristic: "2a24",
  HeartRateService: "180d",
  HeartRateMeasurementCharacteristic: "2a37"
} as const

// Bytes

/** `"0a ff"` style lowercase hex, two digits per byte, with an optional separator. */
export const toHex = (bytes: Uint8Array, separator = ""): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(separator)

/** Bytes from hex, ignoring spaces, colons and a `0x` prefix. Throws on an odd count or a non-hex digit. */
export const fromHex = (hex: string): Uint8Array => {
  const digits = hex.replace(/^0x/i, "").replace(/[\s:-]/g, "")
  if (digits.length % 2 !== 0 || /[^0-9a-f]/i.test(digits)) throw new Error(`"${hex}" isn't hex.`)
  const bytes = new Uint8Array(digits.length / 2)
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(digits.slice(i * 2, i * 2 + 2), 16)
  return bytes
}

const base64Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

// Written out: the JavaScript runtime may have no btoa/atob or TextEncoder.
/** Standard base64 with padding, as react-native-ble-plx passes values. */
export const toBase64 = (bytes: Uint8Array): string => {
  let out = ""
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!, b = bytes[i + 1], c = bytes[i + 2]
    out += base64Alphabet[a >> 2]! + base64Alphabet[((a & 3) << 4) | ((b ?? 0) >> 4)]!
    out += b === undefined ? "=" : base64Alphabet[((b & 15) << 2) | ((c ?? 0) >> 6)]!
    out += c === undefined ? "=" : base64Alphabet[c & 63]!
  }
  return out
}

/** Bytes from standard or URL-safe base64, padded or not. Throws on other characters. */
export const fromBase64 = (base64: string): Uint8Array => {
  const clean = base64.replace(/\s/g, "").replace(/=+$/, "").replace(/-/g, "+").replace(/_/g, "/")
  const out: Array<number> = []
  let buffer = 0, bits = 0
  for (const char of clean) {
    const value = base64Alphabet.indexOf(char)
    if (value < 0) throw new Error(`"${base64}" isn't base64.`)
    buffer = (buffer << 6) | value
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out.push((buffer >> bits) & 0xff)
    }
  }
  return Uint8Array.from(out)
}

/** UTF-8 bytes from a string. */
export const fromUtf8 = (text: string): Uint8Array => {
  const out: Array<number> = []
  for (const char of text) {
    const code = char.codePointAt(0)!
    if (code < 0x80) out.push(code)
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 63))
    else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63))
    else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63))
  }
  return Uint8Array.from(out)
}

/** A string from UTF-8 bytes; malformed sequences become U+FFFD. Trailing NULs, common in device names, are dropped. */
export const toUtf8 = (bytes: Uint8Array): string => {
  let out = ""
  for (let i = 0; i < bytes.length;) {
    const a = bytes[i]!
    const need = a < 0x80 ? 0 : a >> 5 === 6 ? 1 : a >> 4 === 14 ? 2 : a >> 3 === 30 ? 3 : -1
    const tail = bytes.subarray(i + 1, i + 1 + Math.max(need, 0))
    if (need < 0 || tail.length < need || tail.some((byte) => byte >> 6 !== 2)) {
      out += "�"
      i += 1
      continue
    }
    let code = need === 0 ? a : a & (0x3f >> need)
    for (const byte of tail) code = (code << 6) | (byte & 63)
    out += String.fromCodePoint(code)
    i += need + 1
  }
  return out.replace(/\0+$/, "")
}

/** A copy of a native buffer, so the bytes stay valid after the callback. */
const toBytes = (buffer: ArrayBuffer): Uint8Array => new Uint8Array(buffer.slice(0))

/** A fresh ArrayBuffer holding exactly a view's bytes. */
const toBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

// Errors

/** The app may not use Bluetooth: request the permission, or send the person to Settings. */
export class BluetoothUnauthorized extends Schema.TaggedError<BluetoothUnauthorized>()("BluetoothUnauthorized", {
  reason: Schema.String
}) {}

/** Bluetooth is off (or resetting). */
export class BluetoothPoweredOff extends Schema.TaggedError<BluetoothPoweredOff>()("BluetoothPoweredOff", {
  reason: Schema.String
}) {}

/** No Bluetooth Low Energy here: the iOS simulator, or a device without it. */
export class BluetoothUnsupported extends Schema.TaggedError<BluetoothUnsupported>()("BluetoothUnsupported", {
  reason: Schema.String
}) {}

/** The id isn't a device the system knows: scan for it first. */
export class BluetoothDeviceNotFound extends Schema.TaggedError<BluetoothDeviceNotFound>()("BluetoothDeviceNotFound", {
  reason: Schema.String
}) {}

/** Connecting failed. `status` is Android's GATT status (133 is its catch-all). */
export class BluetoothConnectionFailed extends Schema.TaggedError<BluetoothConnectionFailed>()("BluetoothConnectionFailed", {
  reason: Schema.String,
  status: Schema.optional(Schema.Number)
}) {}

/** The device isn't connected, or disconnected during the operation. */
export class BluetoothDisconnected extends Schema.TaggedError<BluetoothDisconnected>()("BluetoothDisconnected", {
  reason: Schema.String
}) {}

/** No answer in time: connecting, or a GATT operation (10 s). */
export class BluetoothTimeout extends Schema.TaggedError<BluetoothTimeout>()("BluetoothTimeout", {
  reason: Schema.String
}) {}

/** The service or characteristic isn't on the device, or services haven't been discovered. */
export class BluetoothCharacteristicNotFound extends Schema.TaggedError<BluetoothCharacteristicNotFound>()(
  "BluetoothCharacteristicNotFound",
  { reason: Schema.String }
) {}

/**
 * Anything else, with the platform's status when it gave one: an ATT error
 * (5 insufficient authentication, 15 insufficient encryption…), a
 * `CBError` code on iOS, a GATT or scan error code on Android. Also bad
 * arguments, such as a UUID that isn't one.
 */
export class BluetoothOperationFailed extends Schema.TaggedError<BluetoothOperationFailed>()("BluetoothOperationFailed", {
  reason: Schema.String,
  status: Schema.optional(Schema.Number)
}) {}

export const BluetoothError = Schema.Union([
  BluetoothUnauthorized,
  BluetoothPoweredOff,
  BluetoothUnsupported,
  BluetoothDeviceNotFound,
  BluetoothConnectionFailed,
  BluetoothDisconnected,
  BluetoothTimeout,
  BluetoothCharacteristicNotFound,
  BluetoothOperationFailed
])
export type BluetoothError = typeof BluetoothError.Type

/**
 * The native module starts each failure with `[code]` or `[code:status]`.
 * Nitro puts the method in front of it on iOS, and the exception's class
 * name and stack trace around it on Android, so look for it in the first line.
 */
const fromNative = (error: unknown): BluetoothError => {
  const firstLine = (error instanceof Error ? error.message : String(error)).split("\n")[0]!
  const match = /\[([a-z-]+)(?::(-?\d+))?\]\s*(.*)$/.exec(firstLine)
  const reason = match?.[3] ?? firstLine
  const status = match?.[2] === undefined ? undefined : Number(match[2])
  switch (match?.[1]) {
    case "unauthorized":
      return new BluetoothUnauthorized({ reason })
    case "powered-off":
      return new BluetoothPoweredOff({ reason })
    case "unsupported":
      return new BluetoothUnsupported({ reason })
    case "device-not-found":
      return new BluetoothDeviceNotFound({ reason })
    case "connection-failed":
      return new BluetoothConnectionFailed({ reason, status })
    case "disconnected":
      return new BluetoothDisconnected({ reason })
    case "timeout":
      return new BluetoothTimeout({ reason })
    case "characteristic-not-found":
      return new BluetoothCharacteristicNotFound({ reason })
    default:
      return new BluetoothOperationFailed({ reason, status })
  }
}

// Native

let native: NativeBluetooth | undefined
const getNative = () => (native ??= new NativeBluetooth())

const call = <A>(run: (bluetooth: NativeBluetooth) => Promise<A>): Effect.Effect<A, BluetoothError> =>
  Effect.tryPromise({ try: () => run(getNative()), catch: fromNative })

// Effects

/** The adapter's state. Never prompts: on iOS it's `unknown` until the permission's been asked for. */
export const getState: Effect.Effect<AdapterState, BluetoothError> = call((b) => b.getState())

/** The Bluetooth permission, without prompting. */
export const getPermissions: Effect.Effect<PermissionResponse, BluetoothError> = call((b) => b.getPermission()).pipe(
  Effect.map(({ canAskAgain, status }) => permissionFromNative(status, canAskAgain))
)

/**
 * Asks for Bluetooth. iOS shows its prompt once, when the app first makes a
 * central manager; Android 12+ asks for "Nearby devices" (scan and
 * connect), and older Android for location, which scanning needs there.
 */
export const requestPermissions: Effect.Effect<PermissionResponse, BluetoothError> = call((b) => b.requestPermission())
  .pipe(Effect.map(({ canAskAgain, status }) => permissionFromNative(status, canAskAgain)))

export interface ConnectOptions {
  /** Fail with `BluetoothTimeout` after this many milliseconds: 10 000 by default. */
  readonly timeoutMs?: number
}

/** Connects to a device a scan found. Succeeds at once when it's already connected. */
export const connect = (deviceId: string, { timeoutMs = 10_000 }: ConnectOptions = {}): Effect.Effect<
  ConnectedDevice,
  BluetoothError
> => call((b) => b.connect(deviceId, timeoutMs))

/** Disconnects, once the link is down. Succeeds when it wasn't connected. */
export const disconnect = (deviceId: string): Effect.Effect<void, BluetoothError> => call((b) => b.disconnect(deviceId))

/** Whether the app has the device connected. */
export const isConnected = (deviceId: string): Effect.Effect<boolean, BluetoothError> =>
  call((b) => b.isConnected(deviceId))

/** Every service and its characteristics. Reads, writes and notifications need this first. */
export const discoverServices = (deviceId: string): Effect.Effect<ReadonlyArray<GattService>, BluetoothError> =>
  call((b) => b.discoverServices(deviceId))

export interface Characteristic {
  readonly deviceId: string
  /** Short (`"180f"`) or full. */
  readonly serviceUUID: string
  /** Short (`"2a19"`) or full. */
  readonly characteristicUUID: string
}

/** Reads a characteristic's value. */
export const read = ({ characteristicUUID, deviceId, serviceUUID }: Characteristic): Effect.Effect<
  Uint8Array,
  BluetoothError
> => call((b) => b.read(deviceId, fullUUID(serviceUUID), fullUUID(characteristicUUID))).pipe(Effect.map(toBytes))

export interface WriteOptions extends Characteristic {
  readonly value: Uint8Array
  /**
   * Wait for the device to acknowledge it (true, the default), or only until
   * it's queued to send. Without a response, a value longer than the MTU
   * less 3 is cut short or dropped by the device.
   */
  readonly withResponse?: boolean
}

/** Writes a characteristic. */
export const write = (
  { characteristicUUID, deviceId, serviceUUID, value, withResponse = true }: WriteOptions
): Effect.Effect<void, BluetoothError> =>
  call((b) => b.write(deviceId, fullUUID(serviceUUID), fullUUID(characteristicUUID), toBuffer(value), withResponse))

/**
 * Asks for a larger MTU (23 to 517) and succeeds with the one in effect.
 * iOS negotiates it by itself when connecting, so there it only reports it.
 */
export const requestMtu = (deviceId: string, mtu: number): Effect.Effect<number, BluetoothError> =>
  call((b) => b.requestMtu(deviceId, mtu))

/** The connected device's signal strength in dBm. */
export const readRssi = (deviceId: string): Effect.Effect<number, BluetoothError> => call((b) => b.readRssi(deviceId))

// Commands

/** The adapter's state. */
export class GetState extends Command.Service<GetState>()("effect-ui-nitro/Bluetooth/GetState", {
  success: AdapterState,
  error: BluetoothError
}) {
  static readonly layer = this.toLayer(() => getState)
}

/** The Bluetooth permission, without prompting. */
export class GetPermissions extends Command.Service<GetPermissions>()("effect-ui-nitro/Bluetooth/GetPermissions", {
  success: PermissionResponse,
  error: BluetoothError
}) {
  static readonly layer = this.toLayer(() => getPermissions)
}

/** Asks for the Bluetooth permission when it hasn't been answered. */
export class RequestPermissions extends Command.Service<RequestPermissions>()(
  "effect-ui-nitro/Bluetooth/RequestPermissions",
  { success: PermissionResponse, error: BluetoothError }
) {
  static readonly layer = this.toLayer(() => requestPermissions)
}

/** Connects to a device. */
export class Connect extends Command.Service<Connect>()("effect-ui-nitro/Bluetooth/Connect", {
  args: { deviceId: Schema.String, timeoutMs: Schema.optional(Schema.Number) },
  success: ConnectedDevice,
  error: BluetoothError
}) {
  static readonly layer = this.toLayer(({ deviceId, timeoutMs }) => connect(deviceId, { timeoutMs }))
}

/** Disconnects a device. */
export class Disconnect extends Command.Service<Disconnect>()("effect-ui-nitro/Bluetooth/Disconnect", {
  args: { deviceId: Schema.String },
  error: BluetoothError
}) {
  static readonly layer = this.toLayer(({ deviceId }) => disconnect(deviceId))
}

/** Whether a device is connected. */
export class IsConnected extends Command.Service<IsConnected>()("effect-ui-nitro/Bluetooth/IsConnected", {
  args: { deviceId: Schema.String },
  success: Schema.Boolean,
  error: BluetoothError
}) {
  static readonly layer = this.toLayer(({ deviceId }) => isConnected(deviceId))
}

/** A connected device's services and characteristics. */
export class DiscoverServices extends Command.Service<DiscoverServices>()("effect-ui-nitro/Bluetooth/DiscoverServices", {
  args: { deviceId: Schema.String },
  success: Schema.Array(GattService),
  error: BluetoothError
}) {
  static readonly layer = this.toLayer(({ deviceId }) => discoverServices(deviceId))
}

/** Reads a characteristic. */
export class Read extends Command.Service<Read>()("effect-ui-nitro/Bluetooth/Read", {
  args: CharacteristicAddress,
  success: Schema.Uint8Array,
  error: BluetoothError
}) {
  static readonly layer = this.toLayer((address) => read(address))
}

/** Writes a characteristic, with a response unless `withResponse` is false. */
export class Write extends Command.Service<Write>()("effect-ui-nitro/Bluetooth/Write", {
  args: { ...CharacteristicAddress, value: Schema.Uint8Array, withResponse: Schema.optional(Schema.Boolean) },
  error: BluetoothError
}) {
  static readonly layer = this.toLayer((options) => write(options))
}

/** Asks for a larger MTU, and reports the one in effect. */
export class RequestMtu extends Command.Service<RequestMtu>()("effect-ui-nitro/Bluetooth/RequestMtu", {
  args: { deviceId: Schema.String, mtu: Schema.Number },
  success: Schema.Number,
  error: BluetoothError
}) {
  static readonly layer = this.toLayer(({ deviceId, mtu }) => requestMtu(deviceId, mtu))
}

/** A connected device's signal strength. */
export class ReadRssi extends Command.Service<ReadRssi>()("effect-ui-nitro/Bluetooth/ReadRssi", {
  args: { deviceId: Schema.String },
  success: Schema.Number,
  error: BluetoothError
}) {
  static readonly layer = this.toLayer(({ deviceId }) => readRssi(deviceId))
}

/** Every Bluetooth Command. */
export type Services =
  | GetState
  | GetPermissions
  | RequestPermissions
  | Connect
  | Disconnect
  | IsConnected
  | DiscoverServices
  | Read
  | Write
  | RequestMtu
  | ReadRssi

/** The live Bluetooth Commands, on the native module. */
export const layer = Layer.mergeAll(
  GetState.layer,
  GetPermissions.layer,
  RequestPermissions.layer,
  Connect.layer,
  Disconnect.layer,
  IsConnected.layer,
  DiscoverServices.layer,
  Read.layer,
  Write.layer,
  RequestMtu.layer,
  ReadRssi.layer
)

// Subscriptions

type Event<A> = { readonly value: A } | { readonly error: BluetoothError }

/** A native listener as a Stream that ends after its first error. */
const listen = <A, Msg>(
  add: (
    bluetooth: NativeBluetooth,
    onValue: (value: A) => void,
    onError: (message: string) => void
  ) => ListenerSubscription,
  onValue: (value: A) => Msg,
  onError: ((error: BluetoothError) => Msg) | undefined,
  bufferSize: number
): Stream.Stream<Msg> =>
  Stream.callback<Event<A>>(
    (queue) => {
      const fail = (error: BluetoothError) => {
        Queue.offerUnsafe(queue, { error })
        Queue.endUnsafe(queue)
      }
      return Effect.acquireRelease(
        Effect.sync((): ListenerSubscription | undefined => {
          try {
            return add(getNative(), (value) => Queue.offerUnsafe(queue, { value }), (message) => fail(fromNative(message)))
          } catch (error) {
            fail(fromNative(error))
            return undefined
          }
        }),
        (subscription) => Effect.sync(() => subscription?.remove())
      )
    },
    // Advertisements and notifications can outpace rendering: keep the latest, not a backlog.
    { bufferSize, strategy: "sliding" }
  ).pipe(
    Stream.filterMap((event) =>
      "value" in event
        ? Result.succeed(onValue(event.value))
        : onError
        ? Result.succeed(onError(event.error))
        : Result.failVoid
    )
  )

/**
 * The adapter's state now and each time it changes, such as when the person
 * turns Bluetooth off or answers the permission prompt.
 */
export const onState = <Msg>(onState: (state: AdapterState) => Msg): Subscription.Subscription<Msg> =>
  Subscription.make(
    "effect-ui-nitro/bluetooth/state",
    Stream.callback<AdapterState>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => getNative().addStateListener((state) => Queue.offerUnsafe(queue, state))),
        (subscription) => Effect.sync(() => subscription.remove())
      ), { bufferSize: 4, strategy: "sliding" }).pipe(Stream.changes, Stream.map(onState))
  )

export interface ScanOptions<Msg> {
  /** Only devices advertising one of these services (short or full UUIDs). All devices by default. */
  readonly serviceUUIDs?: ReadonlyArray<string>
  /**
   * Report a device each time it advertises (to follow its RSSI), not only
   * the first time. False by default.
   */
  readonly allowDuplicates?: boolean
  readonly onDevice: (device: ScannedDevice) => Msg
  /**
   * Sent once when the scan can't start or stops: not permitted
   * (`BluetoothUnauthorized`), off (`BluetoothPoweredOff`), no Bluetooth
   * (`BluetoothUnsupported`), or Android refusing it (`BluetoothOperationFailed`
   * with its scan error code). The Subscription then ends.
   */
  readonly onError?: (error: BluetoothError) => Msg
}

/**
 * Scans while subscribed; the scan stops when the Subscription does. On iOS
 * the first scan shows the permission prompt if it hasn't been answered. A
 * new filter is a new Subscription key, so scanning restarts with it.
 * Android ignores an app that starts more than five scans in 30 seconds, so
 * don't toggle it in a loop.
 *
 * ```ts
 * subscriptions: ({ model }) => [
 *   model.isScanning && Bluetooth.scan({
 *     serviceUUIDs: [Bluetooth.StandardUUID.HeartRateService],
 *     onDevice: (device) => Message.Found({ device }),
 *     onError: (error) => Message.ScanFailed({ reason: error.reason })
 *   })
 * ]
 * ```
 */
export const scan = <Msg>(
  { allowDuplicates = false, onDevice, onError, serviceUUIDs = [] }: ScanOptions<Msg>
): Subscription.Subscription<Msg> => {
  const services = serviceUUIDs.map(fullUUID)
  return Subscription.make(
    "effect-ui-nitro/bluetooth/scan",
    [services.join(","), allowDuplicates],
    () =>
      listen<NativeScannedDevice, Msg>(
        (b, onValue, onFailure) => b.startScan(services, allowDuplicates, onValue, onFailure),
        ({ manufacturerData, ...device }) =>
          onDevice({ ...device, ...(manufacturerData === undefined ? {} : { manufacturerData: toBytes(manufacturerData) }) }),
        onError,
        64
      )
  )
}

export interface NotificationOptions<Msg> extends Characteristic {
  readonly onValue: (value: Uint8Array) => Msg
  /**
   * Sent once when notifications can't be turned on (not connected,
   * services not discovered, the characteristic doesn't notify) or end
   * (`BluetoothDisconnected`). The Subscription then ends.
   */
  readonly onError?: (error: BluetoothError) => Msg
}

/**
 * A characteristic's notifications (or indications, when that's all it
 * offers) while subscribed. Turned on when the first Subscription for the
 * characteristic starts and off when the last one stops. Connect and
 * discover services first.
 */
export const onNotification = <Msg>(
  { characteristicUUID, deviceId, onError, onValue, serviceUUID }: NotificationOptions<Msg>
): Subscription.Subscription<Msg> => {
  const service = fullUUID(serviceUUID)
  const characteristic = fullUUID(characteristicUUID)
  return Subscription.make(
    "effect-ui-nitro/bluetooth/notification",
    [deviceId, service, characteristic],
    () =>
      listen<ArrayBuffer, Msg>(
        (b, onBuffer, onFailure) => b.addNotificationListener(deviceId, service, characteristic, onBuffer, onFailure),
        (buffer) => onValue(toBytes(buffer)),
        onError,
        16
      )
  )
}

/** A disconnect. `error` is left out when the app disconnected the device itself. */
export interface DisconnectEvent {
  readonly deviceId: string
  readonly error?: BluetoothError
}

/** Each time a device the app connected disconnects, whether the app asked or the link dropped. */
export const onDisconnect = <Msg>(onDisconnect: (event: DisconnectEvent) => Msg): Subscription.Subscription<Msg> =>
  Subscription.make(
    "effect-ui-nitro/bluetooth/disconnect",
    Stream.callback<DisconnectEvent>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() =>
          getNative().addDisconnectListener(({ deviceId, error }) =>
            Queue.offerUnsafe(queue, error === undefined ? { deviceId } : { deviceId, error: fromNative(error) })
          )
        ),
        (subscription) => Effect.sync(() => subscription.remove())
      )
    ).pipe(Stream.map(onDisconnect))
  )
