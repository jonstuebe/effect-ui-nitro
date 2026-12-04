// Encrypted key-value storage, after expo-secure-store, on nitro-keychain:
// the Keychain on iOS, AES-GCM under an Android Keystore key on Android.
// nitro-keychain stores a username and password per service, so each key is
// its own service (`<keychainService>:<key>`) and the value is the password.
//
// Components issue the `GetItem`, `SetItem` and `DeleteItem` Commands and map
// their results with `Command.match`; NitroApp provides `layer`. Other Effects
// can use `getItem`, `setItem` and `deleteItem` directly.
import { Command } from "@effect/ui"
import { Effect, Layer, Schema } from "effect"
import * as Keychain from "nitro-keychain"

/**
 * What reading or writing the entry requires: nothing, biometrics, or
 * biometrics with the device passcode as a fallback (below Android 11,
 * biometrics only).
 */
export const AuthenticationMethod = Schema.Literals(["none", "biometry", "deviceCredentials"])
export type AuthenticationMethod = typeof AuthenticationMethod.Type

/** When iOS lets the app read the entry (`kSecAttrAccessible`). Android ignores it. */
export const KeychainAccessible = Schema.Literals([
  "afterFirstUnlock",
  "afterFirstUnlockThisDeviceOnly",
  "always",
  "whenPasscodeSetThisDeviceOnly",
  "alwaysThisDeviceOnly",
  "whenUnlocked",
  "whenUnlockedThisDeviceOnly"
])
export type KeychainAccessible = typeof KeychainAccessible.Type

const optionsFields = {
  /** Groups entries. An entry is only found under the service it was written with. Defaults to `app`. */
  keychainService: Schema.optional(Schema.String),
  /** Defaults to `none`. Reads find the method the entry was written with. */
  requireAuthentication: Schema.optional(AuthenticationMethod),
  /** The message on the authentication prompt (its title on Android). */
  authenticationPrompt: Schema.optional(Schema.String),
  /** iOS only. Defaults to `whenUnlocked`, also when overwriting an entry. */
  keychainAccessible: Schema.optional(KeychainAccessible)
}
export const SecureStoreOptions = Schema.Struct(optionsFields)
export type SecureStoreOptions = typeof SecureStoreOptions.Type

/**
 * Why a call failed:
 * - `InvalidKey`: empty, or a character other than letters, digits, `.`, `-` and `_`.
 * - `ValueTooLarge`: more than `valueBytesLimit` bytes of UTF-8.
 * - `AuthenticationCancelled`: the person dismissed the prompt.
 * - `AuthenticationUnavailable`: no biometrics or passcode set up for the requested method.
 * - `AuthenticationFailed`: the prompt failed, such as after too many attempts.
 * - `Failed`: anything else the Keychain or Keystore reported.
 */
export const SecureStoreErrorCode = Schema.Literals([
  "InvalidKey",
  "ValueTooLarge",
  "AuthenticationCancelled",
  "AuthenticationUnavailable",
  "AuthenticationFailed",
  "Failed"
])
export type SecureStoreErrorCode = typeof SecureStoreErrorCode.Type

export class SecureStoreError extends Schema.TaggedError<SecureStoreError>()("SecureStoreError", {
  code: SecureStoreErrorCode,
  reason: Schema.String
}) {}

/**
 * The most a value may hold, in UTF-8 bytes: Expo's documented limit. Expo
 * only warns past it; here a larger value fails, so it fails the same way
 * on both platforms.
 */
export const valueBytesLimit = 2048

const keyPattern = /^[\w.-]+$/

// nitro-keychain needs a username; every entry uses the same one.
const username = "effect-ui-nitro"

// Keys can't contain ":", so no two (service, key) pairs share a service.
const serviceFor = (key: string, options: SecureStoreOptions) => `${options.keychainService ?? "app"}:${key}`

const accessible: Record<KeychainAccessible, Keychain.ACCESSIBLE> = {
  afterFirstUnlock: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK,
  afterFirstUnlockThisDeviceOnly: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  // Deprecated by Apple; nitro-keychain stores both as after-first-unlock.
  always: Keychain.ACCESSIBLE.ALWAYS,
  alwaysThisDeviceOnly: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  whenPasscodeSetThisDeviceOnly: Keychain.ACCESSIBLE.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
  whenUnlocked: Keychain.ACCESSIBLE.WHEN_UNLOCKED,
  whenUnlockedThisDeviceOnly: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY
}

// `biometry` is invalidated when the enrolled faces or fingers change, as in Expo.
const accessControl = {
  biometry: Keychain.ACCESS_CONTROL.BIOMETRY_CURRENT_SET,
  deviceCredentials: Keychain.ACCESS_CONTROL.BIOMETRY_CURRENT_SET_OR_DEVICE_PASSCODE
} as const

const prompt = (options: SecureStoreOptions): Keychain.AuthenticationPrompt | undefined =>
  options.authenticationPrompt === undefined ? undefined : { title: options.authenticationPrompt }

// Counted by hand: Hermes may not have TextEncoder.
const utf8Length = (value: string): number => {
  let bytes = 0
  for (const char of value) {
    const code = char.codePointAt(0)!
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
  }
  return bytes
}

const validateKey = (key: string): Effect.Effect<void, SecureStoreError> =>
  keyPattern.test(key)
    ? Effect.void
    : Effect.fail(
      new SecureStoreError({
        code: "InvalidKey",
        reason: `"${key}" isn't a valid key. Keys must not be empty and may only contain letters, digits, ".", "-" and "_".`
      })
    )

const call = <A>(run: () => Promise<A>): Effect.Effect<A, SecureStoreError> =>
  Effect.tryPromise({ try: run, catch: fromKeychain })

/** The value stored under `key`, or null when there's none. */
export const getItem = (key: string, options: SecureStoreOptions = {}): Effect.Effect<string | null, SecureStoreError> => {
  const service = serviceFor(key, options)
  return validateKey(key).pipe(
    // No accessControl: a read uses whatever the entry was written with.
    Effect.andThen(call(async () => {
      try {
        return await Keychain.getGenericPassword({ service, authenticationPrompt: prompt(options) })
      } catch (error) {
        // Android reports a `biometry` entry whose enrolment changed; iOS
        // already drops it. Either way it reads as null, as in Expo.
        if (keychainCode(error) !== Keychain.ERROR_CODE.AUTH_INVALIDATED) throw error
        await Keychain.resetGenericPassword({ service })
        return false
      }
    })),
    Effect.map((credentials) => (credentials === false ? null : credentials.password))
  )
}

/** Stores `value` under `key`, replacing any value there. */
export const setItem = (key: string, value: string, options: SecureStoreOptions = {}): Effect.Effect<void, SecureStoreError> => {
  const bytes = utf8Length(value)
  const method = options.requireAuthentication ?? "none"
  return bytes > valueBytesLimit
    ? Effect.fail(
      new SecureStoreError({
        code: "ValueTooLarge",
        reason: `The value is ${bytes} bytes; secure storage holds at most ${valueBytesLimit}.`
      })
    )
    : validateKey(key).pipe(
      Effect.andThen(assertCanAuthenticate(method)),
      Effect.andThen(call(() =>
        Keychain.setGenericPassword(username, value, {
          service: serviceFor(key, options),
          accessible: accessible[options.keychainAccessible ?? "whenUnlocked"],
          ...(method === "none" ? {} : {
            accessControl: accessControl[method],
            // iOS checks this policy before writing; biometry must not accept the passcode.
            authenticationType: method === "biometry"
              ? Keychain.AUTHENTICATION_TYPE.BIOMETRICS
              : Keychain.AUTHENTICATION_TYPE.DEVICE_PASSCODE_OR_BIOMETRICS,
            authenticationPrompt: prompt(options)
          })
        })
      )),
      Effect.asVoid
    )
}

/** Deletes the value under `key`. Deleting a missing key succeeds. */
export const deleteItem = (key: string, options: SecureStoreOptions = {}): Effect.Effect<void, SecureStoreError> =>
  validateKey(key).pipe(
    Effect.andThen(call(() => Keychain.resetGenericPassword({ service: serviceFor(key, options) }))),
    Effect.asVoid
  )

const orFalse = (run: () => Promise<boolean>): Effect.Effect<boolean> =>
  Effect.tryPromise(run).pipe(Effect.orElseSucceed(() => false))

/** Whether `requireAuthentication: "biometry"` can work: strong biometrics are enrolled. */
export const canUseBiometricAuthentication: Effect.Effect<boolean> = orFalse(() =>
  Keychain.getSupportedBiometryType().then((type) => type !== null)
)

/** Whether `requireAuthentication: "deviceCredentials"` can work: the device has a passcode. */
export const canUseDeviceCredentialsAuthentication: Effect.Effect<boolean> = orFalse(() =>
  Keychain.isPasscodeAuthAvailable()
)

// Fails with one message on both platforms, before the package's own check.
const assertCanAuthenticate = (method: AuthenticationMethod): Effect.Effect<void, SecureStoreError> => {
  if (method === "none") return Effect.void
  const [available, reason] = method === "biometry"
    ? [canUseBiometricAuthentication, "No biometrics are set up on this device."]
    : [canUseDeviceCredentialsAuthentication, "This device has no passcode set."]
  return Effect.flatMap(available, (ok) =>
    ok ? Effect.void : Effect.fail(new SecureStoreError({ code: "AuthenticationUnavailable", reason })))
}

/** Reads the value under `key`: a string, or null when there's none. */
export class GetItem extends Command.Service<GetItem>()("effect-ui-nitro/SecureStore/GetItem", {
  args: { key: Schema.String, ...optionsFields },
  success: Schema.NullOr(Schema.String),
  error: SecureStoreError
}) {
  static readonly layer = this.toLayer(({ key, ...options }) => getItem(key, options))
}

/** Stores `value` under `key`. */
export class SetItem extends Command.Service<SetItem>()("effect-ui-nitro/SecureStore/SetItem", {
  args: { key: Schema.String, value: Schema.String, ...optionsFields },
  success: Schema.Void,
  error: SecureStoreError
}) {
  static readonly layer = this.toLayer(({ key, value, ...options }) => setItem(key, value, options))
}

/** Deletes the value under `key`. */
export class DeleteItem extends Command.Service<DeleteItem>()("effect-ui-nitro/SecureStore/DeleteItem", {
  args: { key: Schema.String, ...optionsFields },
  success: Schema.Void,
  error: SecureStoreError
}) {
  static readonly layer = this.toLayer(({ key, ...options }) => deleteItem(key, options))
}

/** The three Commands' services, which NitroApp provides. */
export type SecureStore = GetItem | SetItem | DeleteItem
export const layer = Layer.mergeAll(GetItem.layer, SetItem.layer, DeleteItem.layer)

const codes: Partial<Record<Keychain.ERROR_CODE, SecureStoreErrorCode>> = {
  [Keychain.ERROR_CODE.AUTH_CANCELED]: "AuthenticationCancelled",
  [Keychain.ERROR_CODE.PASSCODE_NOT_SET]: "AuthenticationUnavailable",
  [Keychain.ERROR_CODE.BIOMETRIC_NOT_ENROLLED]: "AuthenticationUnavailable",
  [Keychain.ERROR_CODE.BIOMETRIC_UNAVAILABLE]: "AuthenticationUnavailable",
  [Keychain.ERROR_CODE.BIOMETRIC_TEMPORARILY_UNAVAILABLE]: "AuthenticationUnavailable",
  [Keychain.ERROR_CODE.AUTH_ERROR]: "AuthenticationFailed",
  [Keychain.ERROR_CODE.AUTH_INTERACTION_NOT_ALLOWED]: "AuthenticationFailed",
  [Keychain.ERROR_CODE.BIOMETRIC_LOCKOUT]: "AuthenticationFailed",
  [Keychain.ERROR_CODE.BIOMETRIC_LOCKOUT_PERMANENT]: "AuthenticationFailed",
  [Keychain.ERROR_CODE.BIOMETRIC_TIMEOUT]: "AuthenticationFailed",
  [Keychain.ERROR_CODE.BIOMETRIC_VENDOR_ERROR]: "AuthenticationFailed"
}

/**
 * nitro-keychain rejects with a `KeychainError` whose `code` it parsed from
 * the native message's `[E_...]` prefix, on iOS and Android alike. Anything
 * else, including a code with no counterpart here, is `Failed`, with the
 * package's code kept in the reason.
 */
const fromKeychain = (error: unknown): SecureStoreError => {
  const raw = keychainCode(error)
  const message = error instanceof Error ? error.message : String(error)
  const code = raw === undefined ? undefined : codes[raw]
  return new SecureStoreError({
    code: code ?? "Failed",
    reason: code === undefined && raw !== undefined ? `[${raw}] ${message}` : message
  })
}

const knownCodes = new Set<string>(Object.values(Keychain.ERROR_CODE))

// Read off the object rather than by `instanceof`, which an Error subclass
// may not survive in every bundle.
const keychainCode = (error: unknown): Keychain.ERROR_CODE | undefined => {
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined
  return typeof code === "string" && knownCodes.has(code) ? (code as Keychain.ERROR_CODE) : undefined
}
