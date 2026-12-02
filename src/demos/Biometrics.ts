// Biometric authentication as Commands: each tap issues Authenticate (or
// checks the device), and the outcome comes back as a message the screen
// prints. The native side is Modules/Biometrics.
import { Command, UiSchema } from "@effect/ui"
import { Effect, Schema } from "effect"
import {
  Authenticate,
  type AuthenticateOptions,
  type BiometricsError,
  cancelAuthenticate,
  getEnrolledLevel,
  hasHardware,
  isEnrolled,
  supportedAuthenticationTypes
} from "../effect-ui-nitro/Biometrics"
import * as Color from "../effect-ui-nitro/Color"
import * as NitroUi from "../effect-ui-nitro/NitroUi"

const BiometricsDemoMessage = UiSchema.TaggedEnum({
  ClickedCheckDevice: {},
  ClickedAuthenticate: {},
  ClickedBiometricsOnly: {},
  ClickedStrongOnly: {},
  ClickedCancelAfterDelay: {},
  ClickedTwoPrompts: {},
  CheckedDevice: { line: Schema.String },
  SentCancel: {},
  Authenticated: { label: Schema.String },
  FailedAuthenticate: { label: Schema.String, error: Schema.String }
})
type BiometricsDemoMessage = typeof BiometricsDemoMessage.Type

const describeError = (error: BiometricsError): string =>
  error._tag === "Failed" ? `Failed: ${error.reason}` : error._tag

// Every prompt maps its outcome the same way, labelled with the button that opened it.
const authenticate = (label: string, options: AuthenticateOptions) =>
  Authenticate.make(options).pipe(Command.match({
    onSuccess: () => BiometricsDemoMessage.Authenticated({ label }),
    onFailure: (error) => BiometricsDemoMessage.FailedAuthenticate({ label, error: describeError(error) })
  }))

const CheckDevice = Command.make("CheckDevice", {}, () =>
  Effect.all({ hasHardware, isEnrolled, types: supportedAuthenticationTypes, level: getEnrolledLevel }).pipe(
    Effect.map(({ hasHardware, isEnrolled, types, level }) =>
      BiometricsDemoMessage.CheckedDevice({
        line: `Hardware: ${hasHardware ? "yes" : "no"}. Enrolled: ${isEnrolled ? "yes" : "no"}. Types: ${
          types.length === 0 ? "none" : types.join(", ")
        }. Level: ${level}.`
      })
    )
  ))

// The system prompt covers the app, so a cancel button can't be tapped
// while it's open; this cancels it from the app after a delay instead.
const CancelAfterDelay = Command.make("CancelAfterDelay", {}, () =>
  Effect.sleep("3 seconds").pipe(Effect.andThen(cancelAuthenticate), Effect.as(BiometricsDemoMessage.SentCancel())))

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg | undefined) => {
  const box = h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill, opacity: onPress === undefined ? 0.5 : 1 })
  return (onPress === undefined ? box : box.on("press", onPress))
    .children(h.text.typography({ fontSize: 17, color: Color.system.blue }).children(label))
}

// The newest lines first, so two prompts' outcomes both stay on screen.
const log = (lines: ReadonlyArray<string>, line: string) => [line, ...lines].slice(0, 6)

export const BiometricsDemo = NitroUi.component({
  name: "BiometricsDemo",
  model: Schema.Struct({ lines: Schema.Array(Schema.String) }),
  message: BiometricsDemoMessage
}).make({
  init: () => ({ lines: [] as ReadonlyArray<string> }),
  update: {
    ClickedCheckDevice: ($) => $.run(CheckDevice.make()),
    // The device passcode is the fallback after failed attempts.
    ClickedAuthenticate: ($) =>
      $.run(authenticate("Authenticate", { promptMessage: "Sign in to the Biometrics demo" })),
    // No passcode fallback. With nothing enrolled this fails with NotEnrolled.
    ClickedBiometricsOnly: ($) =>
      $.run(authenticate("Biometrics only", {
        promptMessage: "Sign in with biometrics only",
        disableDeviceFallback: true,
        cancelLabel: "Not now",
        fallbackLabel: "Use a password"
      })),
    ClickedStrongOnly: ($) =>
      $.run(authenticate("Strong biometrics", {
        promptMessage: "Sign in with a Class 3 biometric",
        disableDeviceFallback: true,
        biometricsSecurityLevel: "strong",
        requireConfirmation: false
      })),
    ClickedCancelAfterDelay: ($) =>
      $.run(authenticate("Cancel after 3 s", { promptMessage: "This closes itself in 3 seconds" }))
        .run(CancelAfterDelay.make()),
    // The second prompt fails at once with AppCancel; the first stays open.
    ClickedTwoPrompts: ($) =>
      $.run(authenticate("First of two", { promptMessage: "The first of two prompts" }))
        .run(authenticate("Second of two", { promptMessage: "The second of two prompts" })),
    CheckedDevice: ($, { line }) => $.evolve({ lines: (lines) => log(lines, line) }),
    SentCancel: ($) => $.evolve({ lines: (lines) => log(lines, "Sent cancelAuthenticate.") }),
    Authenticated: ($, { label }) => $.evolve({ lines: (lines) => log(lines, `${label}: authenticated.`) }),
    FailedAuthenticate: ($, { label, error }) => $.evolve({ lines: (lines) => log(lines, `${label}: ${error}`) })
  },
  view: (h, { lines }) => {
    // One prompt at a time, except for the button that shows what a second one does.
    const idle = !h.isRunning(Authenticate)
    const press = (message: BiometricsDemoMessage): BiometricsDemoMessage | undefined => (idle ? message : undefined)
    return h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "Face ID, Touch ID or the passcode on iOS; BiometricPrompt on Android. Outcomes appear below, newest first."
        ),
        h.view.layout({ marginVertical: 6, gap: 4 }).children(
          ...(lines.length === 0 ? ["Nothing checked yet."] : lines).map((line, index) =>
            h.text.typography({ fontSize: 15, color: index === 0 ? Color.system.label : Color.system.secondaryLabel })
              .children(line)
          ),
          ...(idle ? [] : [h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children("Prompt open…")])
        ),
        Button(h, "Check the device", press(BiometricsDemoMessage.ClickedCheckDevice())),
        Button(h, "Authenticate", press(BiometricsDemoMessage.ClickedAuthenticate())),
        Button(h, "Biometrics only", press(BiometricsDemoMessage.ClickedBiometricsOnly())),
        Button(h, "Strong biometrics only", press(BiometricsDemoMessage.ClickedStrongOnly())),
        Button(h, "Authenticate, cancel after 3 s", press(BiometricsDemoMessage.ClickedCancelAfterDelay())),
        Button(h, "Open two prompts (second fails)", press(BiometricsDemoMessage.ClickedTwoPrompts()))
      )
    )
  }
})
