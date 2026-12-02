import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/SecureStore'

/**
 * What a read or write of the entry requires, as in Expo:
 * `none`, `biometry` (biometrics only), or `deviceCredentials` (biometrics,
 * falling back to the device passcode, PIN, pattern or password).
 */
export type AuthenticationMethod = 'none' | 'biometry' | 'deviceCredentials'

/**
 * When iOS lets the app read the entry: the `kSecAttrAccessible` values,
 * named as Expo names them. Android ignores it.
 */
export type KeychainAccessible =
  | 'afterFirstUnlock'
  | 'afterFirstUnlockThisDeviceOnly'
  | 'always'
  | 'whenPasscodeSetThisDeviceOnly'
  | 'alwaysThisDeviceOnly'
  | 'whenUnlocked'
  | 'whenUnlockedThisDeviceOnly'

export interface SecureStoreOptions {
  /**
   * Groups entries: the keychain item's service on iOS, the Keystore key's
   * alias and the entry's prefix on Android. Defaults to `app`. An entry is
   * only found again under the service it was written with.
   */
  keychainService?: string
  /** Defaults to `none`. */
  requireAuthentication?: AuthenticationMethod
  /** The message on the authentication prompt. */
  authenticationPrompt?: string
  /**
   * iOS only. Defaults to `whenUnlocked`. Overwriting an entry without it
   * keeps the entry's accessibility.
   */
  keychainAccessible?: KeychainAccessible
}

/**
 * Encrypted key-value storage, after `expo-secure-store`: the Keychain on
 * iOS; on Android, values encrypted with AES-GCM under an Android Keystore
 * key and kept in the app's SharedPreferences.
 *
 * Failures reject with a message that starts with a bracketed code, so the
 * JavaScript side can tell them apart: `[AuthenticationCancelled]`,
 * `[AuthenticationUnavailable]`, `[AuthenticationFailed]`, `[InvalidKey]`
 * or `[Failed]`.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridSecureStore' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridSecureStore' } })
export declare class SecureStore extends HybridObject {
  public constructor()
  /**
   * The value stored under `key`, or undefined when there's none, or when
   * Android can no longer decrypt it (its Keystore key was invalidated, or
   * the app was reinstalled).
   */
  getItem(key: string, options: SecureStoreOptions): Promise<string | undefined>
  /** Stores `value` under `key`, replacing any value already there. */
  setItem(key: string, value: string, options: SecureStoreOptions): Promise<void>
  /** Deletes the value under `key`. Deleting a missing key succeeds. */
  deleteItem(key: string, options: SecureStoreOptions): Promise<void>
  /** Whether biometrics are set up, so `requireAuthentication: 'biometry'` can work. */
  canUseBiometricAuthentication(): boolean
  /**
   * Whether the device has a passcode, so `requireAuthentication:
   * 'deviceCredentials'` can work. Always false below Android 11.
   */
  canUseDeviceCredentialsAuthentication(): boolean
}
