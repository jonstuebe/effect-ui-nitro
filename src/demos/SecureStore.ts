// Secure storage as Commands: each tap issues GetItem, SetItem or DeleteItem,
// and the result comes back as a message the screen prints. The native side
// is Modules/SecureStore.
import { Command, UiSchema } from "@effect/ui"
import { Effect, Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import {
  canUseBiometricAuthentication,
  canUseDeviceCredentialsAuthentication,
  DeleteItem,
  GetItem,
  SecureStoreErrorCode,
  SetItem
} from "../effect-ui-nitro/SecureStore"

const tokenKey = "demo.token"
const biometricKey = "demo.biometric"

const SecureStoreDemoMessage = UiSchema.TaggedEnum({
  ClickedSave: {},
  ClickedRead: {},
  ClickedDelete: {},
  ClickedSaveWithBiometrics: {},
  ClickedReadWithBiometrics: {},
  ClickedSaveBadKey: {},
  ClickedSaveTooLarge: {},
  ClickedCheckAuthentication: {},
  SucceededSetItem: { key: Schema.String, value: Schema.String },
  SucceededGetItem: { key: Schema.String, value: Schema.NullOr(Schema.String) },
  SucceededDeleteItem: { key: Schema.String },
  FailedSecureStore: { code: SecureStoreErrorCode, reason: Schema.String },
  CompletedCheckAuthentication: { biometrics: Schema.Boolean, deviceCredentials: Schema.Boolean }
})
type SecureStoreDemoMessage = typeof SecureStoreDemoMessage.Type

const failed = ({ code, reason }: { readonly code: SecureStoreErrorCode; readonly reason: string }) =>
  SecureStoreDemoMessage.FailedSecureStore({ code, reason })

const save = (args: Parameters<typeof SetItem.make>[0]) =>
  SetItem.make(args).pipe(Command.match({
    onSuccess: () => SecureStoreDemoMessage.SucceededSetItem({ key: args.key, value: args.value }),
    onFailure: failed
  }))

const read = (args: Parameters<typeof GetItem.make>[0]) =>
  GetItem.make(args).pipe(Command.match({
    onSuccess: (value) => SecureStoreDemoMessage.SucceededGetItem({ key: args.key, value }),
    onFailure: failed
  }))

const CheckAuthentication = Command.make("CheckAuthentication", {}, () =>
  Effect.all({ biometrics: canUseBiometricAuthentication, deviceCredentials: canUseDeviceCredentialsAuthentication })
    .pipe(Effect.map(SecureStoreDemoMessage.CompletedCheckAuthentication)))

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg | undefined) => {
  const box = h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill, opacity: onPress === undefined ? 0.5 : 1 })
  return (onPress === undefined ? box : box.on("press", onPress))
    .children(h.text.typography({ fontSize: 17, color: Color.system.blue }).children(label))
}

export const SecureStoreDemo = NitroUi.component({
  name: "SecureStoreDemo",
  model: Schema.Struct({ saves: Schema.Number, status: Schema.String }),
  message: SecureStoreDemoMessage
}).make({
  init: () => ({ saves: 0, status: "Nothing stored or read yet." }),
  update: {
    // Each save writes a new value, so a read shows which one survived.
    ClickedSave: ($) =>
      $.evolve({ saves: (n) => n + 1 }).run(save({ key: tokenKey, value: `secret-${$.model.saves + 1}` })),
    ClickedRead: ($) => $.run(read({ key: tokenKey })),
    ClickedDelete: ($) =>
      $.run(DeleteItem.make({ key: tokenKey }).pipe(Command.match({
        onSuccess: () => SecureStoreDemoMessage.SucceededDeleteItem({ key: tokenKey }),
        onFailure: failed
      }))),
    ClickedSaveWithBiometrics: ($) =>
      $.run(save({
        key: biometricKey,
        value: "unlocked-with-biometrics",
        requireAuthentication: "biometry",
        authenticationPrompt: "Save the demo secret"
      })),
    ClickedReadWithBiometrics: ($) =>
      $.run(read({ key: biometricKey, authenticationPrompt: "Read the demo secret" })),
    // The typed failures: the API rejects these before reaching native code.
    ClickedSaveBadKey: ($) => $.run(save({ key: "bad key!", value: "x" })),
    ClickedSaveTooLarge: ($) => $.run(save({ key: tokenKey, value: "x".repeat(3000) })),
    ClickedCheckAuthentication: ($) => $.run(CheckAuthentication.make()),
    SucceededSetItem: ($, { key, value }) => $.evolve({ status: `Saved "${value}" under ${key}.` }),
    SucceededGetItem: ($, { key, value }) =>
      $.evolve({ status: value === null ? `No value under ${key}.` : `Read "${value}" from ${key}.` }),
    SucceededDeleteItem: ($, { key }) => $.evolve({ status: `Deleted ${key}.` }),
    FailedSecureStore: ($, { code, reason }) => $.evolve({ status: `Failed (${code}): ${reason}` }),
    CompletedCheckAuthentication: ($, { biometrics, deviceCredentials }) =>
      $.evolve({
        status: `Biometrics: ${biometrics ? "available" : "unavailable"}. Device passcode: ${
          deviceCredentials ? "available" : "unavailable"
        }.`
      })
  },
  view: (h, { status }) => {
    // One call at a time, so a second tap can't race a prompt that's open.
    const idle = !h.isRunning(GetItem) && !h.isRunning(SetItem) && !h.isRunning(DeleteItem)
    const press = (message: SecureStoreDemoMessage): SecureStoreDemoMessage | undefined => (idle ? message : undefined)
    return h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "Encrypted key-value storage: the Keychain on iOS, an Android Keystore key on Android. Values survive app restarts."
        ),
        h.text.layout({ marginVertical: 6 }).typography({ fontSize: 15 }).children(idle ? status : "Working…"),
        Button(h, "Save a new token", press(SecureStoreDemoMessage.ClickedSave())),
        Button(h, "Read the token", press(SecureStoreDemoMessage.ClickedRead())),
        Button(h, "Delete the token", press(SecureStoreDemoMessage.ClickedDelete())),
        Button(h, "Check biometrics", press(SecureStoreDemoMessage.ClickedCheckAuthentication())),
        Button(h, "Save with biometrics", press(SecureStoreDemoMessage.ClickedSaveWithBiometrics())),
        Button(h, "Read with biometrics", press(SecureStoreDemoMessage.ClickedReadWithBiometrics())),
        Button(h, "Save with a bad key (fails)", press(SecureStoreDemoMessage.ClickedSaveBadKey())),
        Button(h, "Save 3000 bytes (fails)", press(SecureStoreDemoMessage.ClickedSaveTooLarge()))
      )
    )
  }
})
