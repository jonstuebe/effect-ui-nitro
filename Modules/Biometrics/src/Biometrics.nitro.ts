import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/Biometrics'

/** A kind of biometric the device has, as Expo's `AuthenticationType`. */
export type AuthenticationType = 'fingerprint' | 'facialRecognition' | 'iris'

/**
 * The strongest authentication the device has set up, as Expo's
 * `SecurityLevel`: none, a passcode/PIN/pattern only, or a weak (Android
 * Class 2) or strong (Class 3) biometric. iOS biometrics are all strong.
 */
export type SecurityLevel = 'none' | 'secret' | 'biometricWeak' | 'biometricStrong'

/** Android only: the biometric class the prompt accepts. */
export type BiometricsSecurityLevel = 'weak' | 'strong'

/** Why authentication didn't succeed, after Expo's `LocalAuthenticationError`. */
export type AuthenticationError =
  | 'userCancel'
  | 'systemCancel'
  | 'appCancel'
  | 'userFallback'
  | 'notEnrolled'
  | 'notAvailable'
  | 'lockout'
  | 'passcodeNotSet'
  | 'authenticationFailed'
  | 'timeout'
  | 'unableToProcess'
  | 'noSpace'
  | 'invalidContext'
  | 'unknown'

export interface AuthenticateOptions {
  /** The prompt's reason on iOS, its title on Android. */
  promptMessage?: string
  /** The cancel button's label. */
  cancelLabel?: string
  /**
   * Biometrics only, with no fallback to the device passcode. Defaults to
   * false: the system offers the passcode after failed attempts.
   */
  disableDeviceFallback?: boolean
  /**
   * iOS: the fallback button's label, shown after a failed attempt; empty
   * hides it. Android 9 and 10 with `strong`: the button that opens the
   * screen lock.
   */
  fallbackLabel?: string
  /** Android only. Defaults to `weak`. */
  biometricsSecurityLevel?: BiometricsSecurityLevel
  /** Android only: ask for a tap after a passive biometric (face). Defaults to true. */
  requireConfirmation?: boolean
}

/** How the prompt ended. `error` is set when `success` is false. */
export interface AuthenticateResult {
  success: boolean
  error?: AuthenticationError
  /** The platform's own description of the error. */
  message?: string
}

/**
 * Biometric authentication, after `expo-local-authentication`:
 * `LocalAuthentication`'s `LAContext` on iOS, androidx `BiometricPrompt` on
 * Android. nitro-ui 0.3.0 has none.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridBiometrics' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridBiometrics' } })
export declare class Biometrics extends HybridObject {
  public constructor()
  /** Whether the device has biometric hardware, enrolled or not. */
  hasHardware(): boolean
  /** Whether a biometric is enrolled and usable. */
  isEnrolled(): boolean
  /** The kinds of biometric the device has. */
  supportedAuthenticationTypes(): AuthenticationType[]
  /** The strongest authentication set up on the device. */
  getEnrolledLevel(): SecurityLevel
  /**
   * Shows the system prompt and resolves when it closes, with the reason when
   * it didn't succeed. Rejects only when there's no screen to show it over.
   * A second call while a prompt is open resolves with `appCancel`.
   */
  authenticate(options: AuthenticateOptions): Promise<AuthenticateResult>
  /** Closes the open prompt; it resolves with `appCancel`. Does nothing when none is open. */
  cancelAuthenticate(): void
}
