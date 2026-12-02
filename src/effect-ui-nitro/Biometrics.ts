// Biometric authentication, after expo-local-authentication: LAContext on
// iOS, androidx BiometricPrompt on Android. nitro-ui 0.3.0 has none, so the
// native side is the app-local module in Modules/Biometrics.
//
// Components issue the Commands (`Authenticate`, `GetEnrolledLevel`, ...)
// and map their results with `Command.match`; NitroApp provides `layer`.
// Other Effects can use `authenticate`, `getEnrolledLevel` and the rest
// directly. Interrupting `authenticate` closes its prompt.
import { Command } from "@effect/ui"
import { type AuthenticateResult, Biometrics as NativeBiometrics } from "app-biometrics"
import { Effect, Layer, Schema } from "effect"

/** A kind of biometric the device has. Optic ID counts as `iris`. */
export const AuthenticationType = Schema.Literals(["fingerprint", "facialRecognition", "iris"])
export type AuthenticationType = typeof AuthenticationType.Type

/**
 * The strongest authentication set up on the device: none, a passcode, PIN
 * or pattern only (`secret`), or a weak (Android Class 2) or strong (Class
 * 3) biometric. Every iOS biometric is strong.
 */
export const SecurityLevel = Schema.Literals(["none", "secret", "biometricWeak", "biometricStrong"])
export type SecurityLevel = typeof SecurityLevel.Type

/** Android only: `strong` accepts Class 3 biometrics only, `weak` Class 2 too. */
export const BiometricsSecurityLevel = Schema.Literals(["weak", "strong"])
export type BiometricsSecurityLevel = typeof BiometricsSecurityLevel.Type

const optionsFields = {
  /** The reason on the iOS prompt, the title on Android. Defaults to "Authenticate". */
  promptMessage: Schema.optional(Schema.String),
  /** The cancel button's label. On Android it only shows with `disableDeviceFallback`. */
  cancelLabel: Schema.optional(Schema.String),
  /**
   * Biometrics only: no falling back to the device passcode. Defaults to
   * false. On iOS the prompt's fallback button then fails with `UserFallback`,
   * for the app to offer its own sign-in.
   */
  disableDeviceFallback: Schema.optional(Schema.Boolean),
  /**
   * iOS: the fallback button's label, shown after a failed attempt; an empty
   * string hides it. Android 9 and 10 with `biometricsSecurityLevel: "strong"`:
   * the button that opens the screen lock.
   */
  fallbackLabel: Schema.optional(Schema.String),
  /** Android only. Defaults to `weak`. */
  biometricsSecurityLevel: Schema.optional(BiometricsSecurityLevel),
  /** Android only: ask for a tap after a passive biometric (face). Defaults to true. */
  requireConfirmation: Schema.optional(Schema.Boolean)
}
export const AuthenticateOptions = Schema.Struct(optionsFields)
export type AuthenticateOptions = typeof AuthenticateOptions.Type

// Errors

/** The person dismissed the prompt. */
export class UserCancel extends Schema.TaggedError<UserCancel>()("UserCancel", {}) {}
/** The system closed the prompt: the app went to the background, a call came in. */
export class SystemCancel extends Schema.TaggedError<SystemCancel>()("SystemCancel", {}) {}
/** The app closed the prompt with `cancelAuthenticate`, or one was already open. */
export class AppCancel extends Schema.TaggedError<AppCancel>()("AppCancel", {}) {}
/** iOS, with `disableDeviceFallback`: the person tapped the fallback button. */
export class UserFallback extends Schema.TaggedError<UserFallback>()("UserFallback", {}) {}
/** No biometric is enrolled. */
export class NotEnrolled extends Schema.TaggedError<NotEnrolled>()("NotEnrolled", {}) {}
/** No biometric hardware, it's busy, or the person turned Face ID off for the app. */
export class NotAvailable extends Schema.TaggedError<NotAvailable>()("NotAvailable", {}) {}
/** Too many failed attempts: biometrics are locked until the passcode is entered. */
export class Lockout extends Schema.TaggedError<Lockout>()("Lockout", {}) {}
/** The device has no passcode or screen lock, so it can't authenticate anyone. */
export class PasscodeNotSet extends Schema.TaggedError<PasscodeNotSet>()("PasscodeNotSet", {}) {}
/** iOS: the person didn't match. Android's prompt retries instead, then locks out. */
export class AuthenticationFailed extends Schema.TaggedError<AuthenticationFailed>()("AuthenticationFailed", {}) {}
/** Android: the prompt waited too long for a biometric. */
export class Timeout extends Schema.TaggedError<Timeout>()("Timeout", {}) {}
/** Anything else, with the platform's description. */
export class Failed extends Schema.TaggedError<Failed>()("Failed", {
  reason: Schema.String
}) {}

export const BiometricsError = Schema.Union([
  UserCancel,
  SystemCancel,
  AppCancel,
  UserFallback,
  NotEnrolled,
  NotAvailable,
  Lockout,
  PasscodeNotSet,
  AuthenticationFailed,
  Timeout,
  Failed
])
export type BiometricsError = typeof BiometricsError.Type

const fromResult = ({ error, message }: AuthenticateResult): BiometricsError => {
  switch (error) {
    case "userCancel":
      return new UserCancel()
    case "systemCancel":
      return new SystemCancel()
    case "appCancel":
      return new AppCancel()
    case "userFallback":
      return new UserFallback()
    case "notEnrolled":
      return new NotEnrolled()
    case "notAvailable":
      return new NotAvailable()
    case "lockout":
      return new Lockout()
    case "passcodeNotSet":
      return new PasscodeNotSet()
    case "authenticationFailed":
      return new AuthenticationFailed()
    case "timeout":
      return new Timeout()
    default:
      return new Failed({ reason: message ?? error ?? "Authentication failed." })
  }
}

/**
 * Nitro prefixes the native message with the method on iOS, and on Android
 * it's the exception's whole description, class name and stack trace included.
 */
const nativeReason = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).split("\n")[0]!
    .replace(/^Biometrics\.\w+\(\.\.\.\):\s*/, "")
    .replace(/^[\w.$]+(Exception|Error):\s*/, "")

// Native

let native: NativeBiometrics | undefined
const getNative = () => (native ??= new NativeBiometrics())

// Effects

/** Whether the device has biometric hardware, enrolled or not. */
export const hasHardware: Effect.Effect<boolean> = Effect.sync(() => getNative().hasHardware())

/** Whether a biometric is enrolled. Still true while biometrics are locked out on iOS. */
export const isEnrolled: Effect.Effect<boolean> = Effect.sync(() => getNative().isEnrolled())

/** The kinds of biometric the device has. Empty without hardware. */
export const supportedAuthenticationTypes: Effect.Effect<ReadonlyArray<AuthenticationType>> = Effect.sync(() =>
  getNative().supportedAuthenticationTypes()
)

/** The strongest authentication set up on the device. */
export const getEnrolledLevel: Effect.Effect<SecurityLevel> = Effect.sync(() => getNative().getEnrolledLevel())

/**
 * Shows the system prompt, and succeeds once the person authenticates.
 * Interrupting it closes the prompt.
 */
export const authenticate = (options: AuthenticateOptions = {}): Effect.Effect<void, BiometricsError> =>
  Effect.callback<void, BiometricsError>((resume) => {
    getNative().authenticate(options).then(
      (result) => resume(result.success ? Effect.void : Effect.fail(fromResult(result))),
      (error) => resume(Effect.fail(new Failed({ reason: nativeReason(error) })))
    )
    return Effect.sync(() => getNative().cancelAuthenticate())
  })

/** Closes the open prompt, which then fails with `AppCancel`. Does nothing when none is open. */
export const cancelAuthenticate: Effect.Effect<void> = Effect.sync(() => getNative().cancelAuthenticate())

// Commands

/** Whether the device has biometric hardware. */
export class HasHardware extends Command.Service<HasHardware>()("effect-ui-nitro/Biometrics/HasHardware", {
  success: Schema.Boolean
}) {
  static readonly layer = this.toLayer(() => hasHardware)
}

/** Whether a biometric is enrolled. */
export class IsEnrolled extends Command.Service<IsEnrolled>()("effect-ui-nitro/Biometrics/IsEnrolled", {
  success: Schema.Boolean
}) {
  static readonly layer = this.toLayer(() => isEnrolled)
}

/** The kinds of biometric the device has. */
export class SupportedAuthenticationTypes extends Command.Service<SupportedAuthenticationTypes>()(
  "effect-ui-nitro/Biometrics/SupportedAuthenticationTypes",
  { success: Schema.Array(AuthenticationType) }
) {
  static readonly layer = this.toLayer(() => supportedAuthenticationTypes)
}

/** The strongest authentication set up on the device. */
export class GetEnrolledLevel extends Command.Service<GetEnrolledLevel>()("effect-ui-nitro/Biometrics/GetEnrolledLevel", {
  success: SecurityLevel
}) {
  static readonly layer = this.toLayer(() => getEnrolledLevel)
}

/**
 * Shows the system prompt, and succeeds once the person authenticates.
 * One prompt opens at a time: a second fails with `AppCancel`, so check
 * `h.isRunning(Authenticate)` before issuing it.
 */
export class Authenticate extends Command.Service<Authenticate>()("effect-ui-nitro/Biometrics/Authenticate", {
  args: optionsFields,
  success: Schema.Void,
  error: BiometricsError
}) {
  static readonly layer = this.toLayer((options) => authenticate(options))
}

/** Closes the open prompt, which then fails with `AppCancel`. */
export class CancelAuthenticate extends Command.Service<CancelAuthenticate>()(
  "effect-ui-nitro/Biometrics/CancelAuthenticate",
  { success: Schema.Void }
) {
  static readonly layer = this.toLayer(() => cancelAuthenticate)
}

/** Every biometrics Command, which NitroApp provides. */
export type Services =
  | HasHardware
  | IsEnrolled
  | SupportedAuthenticationTypes
  | GetEnrolledLevel
  | Authenticate
  | CancelAuthenticate

export const layer = Layer.mergeAll(
  HasHardware.layer,
  IsEnrolled.layer,
  SupportedAuthenticationTypes.layer,
  GetEnrolledLevel.layer,
  Authenticate.layer,
  CancelAuthenticate.layer
)
