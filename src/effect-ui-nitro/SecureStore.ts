// Encrypted key-value storage, after expo-secure-store: the Keychain on iOS,
// AES-GCM under an Android Keystore key on Android. nitro-ui 0.3.0 has none,
// so the native side is the app-local module in Modules/SecureStore.
//
// Components issue the `GetItem`, `SetItem` and `DeleteItem` Commands and map
// their results with `Command.match`; NitroApp provides `layer`. Other Effects
// can use `getItem`, `setItem` and `deleteItem` directly.
import { Command } from "@effect/ui"
import { SecureStore as NativeSecureStore } from "app-securestore"
import { Effect, Layer, Schema } from "effect"

/**
 * What reading or writing the entry requires: nothing, biometrics, or
 * biometrics with the device passcode as a fallback (Android 11 and later).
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
  /** iOS only. Defaults to `whenUnlocked`; an overwrite without it keeps the entry's. */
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

let native: NativeSecureStore | undefined
const getNative = () => (native ??= new NativeSecureStore())

const keyPattern = /^[\w.-]+$/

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

const call = <A>(run: (store: NativeSecureStore) => Promise<A>): Effect.Effect<A, SecureStoreError> =>
  Effect.tryPromise({ try: () => run(getNative()), catch: fromNative })

/** The value stored under `key`, or null when there's none. */
export const getItem = (key: string, options: SecureStoreOptions = {}): Effect.Effect<string | null, SecureStoreError> =>
  validateKey(key).pipe(
    Effect.andThen(call((store) => store.getItem(key, options))),
    Effect.map((value) => value ?? null)
  )

/** Stores `value` under `key`, replacing any value there. */
export const setItem = (key: string, value: string, options: SecureStoreOptions = {}): Effect.Effect<void, SecureStoreError> => {
  const bytes = utf8Length(value)
  return bytes > valueBytesLimit
    ? Effect.fail(
      new SecureStoreError({
        code: "ValueTooLarge",
        reason: `The value is ${bytes} bytes; secure storage holds at most ${valueBytesLimit}.`
      })
    )
    : validateKey(key).pipe(Effect.andThen(call((store) => store.setItem(key, value, options))))
}

/** Deletes the value under `key`. Deleting a missing key succeeds. */
export const deleteItem = (key: string, options: SecureStoreOptions = {}): Effect.Effect<void, SecureStoreError> =>
  validateKey(key).pipe(Effect.andThen(call((store) => store.deleteItem(key, options))))

/** Whether `requireAuthentication: "biometry"` can work: biometrics are enrolled. */
export const canUseBiometricAuthentication: Effect.Effect<boolean> = Effect.sync(() =>
  getNative().canUseBiometricAuthentication()
)

/** Whether `requireAuthentication: "deviceCredentials"` can work. Always false below Android 11. */
export const canUseDeviceCredentialsAuthentication: Effect.Effect<boolean> = Effect.sync(() =>
  getNative().canUseDeviceCredentialsAuthentication()
)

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

/**
 * The native modules start each message with a bracketed code. Nitro
 * prefixes it with the method (`SecureStore.getItem(...): `) on iOS, and on
 * Android it's the exception's whole description, class name and stack
 * trace included.
 */
const fromNative = (error: unknown): SecureStoreError => {
  const message = error instanceof Error ? error.message : String(error)
  const firstLine = message.split("\n")[0]!
    .replace(/^SecureStore\.\w+\(\.\.\.\):\s*/, "")
    .replace(/^[\w.$]+(Exception|Error):\s*/, "")
  const match = /^\[(\w+)\]\s*(.*)$/.exec(firstLine)
  const code = match && Schema.is(SecureStoreErrorCode)(match[1]) ? match[1] : "Failed"
  return new SecureStoreError({ code, reason: match ? match[2]! : firstLine })
}
