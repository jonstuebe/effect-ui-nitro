// Runs an Effect UI root component in every nitro-ui window, in place of
// nitro-ui's React `registerApp`.
import { type Component, Renderer } from "@effect/ui"
import { Context, Effect, Layer } from "effect"
import { Application, ViewController, Window } from "nitro-ui-renderer"
import * as Keyboard from "./Keyboard"
import * as NitroEnvironment from "./NitroEnvironment"
import * as NitroHost from "./NitroHost"
import * as ImageHost from "./elements/ImageHost"
import "./elements/ListHost"
import "./elements/ScrollViewHost"
import "./elements/TextInputHost"
import * as NitroUi from "./NitroUi"
import * as SecureStore from "./SecureStore"
import * as Share from "./Share"
import * as Clipboard from "./Clipboard"
import * as FileSystem from "./FileSystem"
import * as Permissions from "./Permissions"
import * as Haptics from "./Haptics"
import * as Sensors from "./Sensors"
import * as Camera from "./Camera"
import * as ImagePicker from "./ImagePicker"
import * as MediaLibrary from "./MediaLibrary"
import * as Audio from "./Audio"
import * as Video from "./Video"
import * as Location from "./Location"
import * as Notifications from "./Notifications"
import * as Biometrics from "./Biometrics"
import * as KeepAwake from "./KeepAwake"
import * as ScreenOrientation from "./ScreenOrientation"
import * as SplashScreen from "./SplashScreen"
import * as TrackingTransparency from "./TrackingTransparency"
import * as StatusBar from "./StatusBar"
import * as MailComposer from "./MailComposer"
import * as SMS from "./SMS"

/**
 * In debug builds, nitro-ui's dev client hides its "Loading JS bundle" overlay
 * when React reports its first commit through the devtools hook
 * (nitro-ui-bundler/src/client/index.ts). There is no React here, so we report
 * the first render through that same hook. Release builds have no hook.
 */
const signalFirstRender = (): void => {
  const hook = (globalThis as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: { onCommitFiberRoot?: (...args: Array<unknown>) => void } })
    .__REACT_DEVTOOLS_GLOBAL_HOOK__
  try {
    hook?.onCommitFiberRoot?.()
  } catch {
    // The hook's own React Refresh handler expects a fiber root; the overlay is already hidden by then.
  }
}

/**
 * The services every component may require: the host, and the native
 * services this module provides with it, such as the share sheet.
 */
// The native capability services, provided to every window as one layer.
// (A pipe takes at most 20 steps, so they can't each be a separate provide.)
const capabilities = Layer.mergeAll(
  Share.Share.layer,
  Clipboard.layer,
  FileSystem.layer,
  SecureStore.layer,
  Permissions.layer,
  Haptics.layer,
  Sensors.layer,
  Camera.layer,
  ImagePicker.layer,
  MediaLibrary.layer,
  Audio.layer,
  Video.layer,
  Location.layer,
  Notifications.layer,
  Biometrics.layer,
  KeepAwake.layer,
  ScreenOrientation.layer,
  SplashScreen.layer,
  TrackingTransparency.layer,
  StatusBar.layer,
  MailComposer.layer
)

export type Services = NitroUi.Host | Share.Share | Clipboard.Services | FileSystem.Commands | SecureStore.SecureStore | Permissions.Services | Haptics.Services | Sensors.Services | Camera.Services | ImagePicker.Services | MediaLibrary.Commands | Audio.Services | Video.Services | Location.Services | Notifications.Commands | Biometrics.Services | KeepAwake.Services | ScreenOrientation.Services | SplashScreen.Services | TrackingTransparency.Services | StatusBar.Services | MailComposer.Services
  SMS.layer
)

export type Services = NitroUi.Host | Share.Share | Clipboard.Services | FileSystem.Commands | SecureStore.SecureStore | Permissions.Services | Haptics.Services | Sensors.Services | Camera.Services | ImagePicker.Services | MediaLibrary.Commands | Audio.Services | Video.Services | Location.Services | Notifications.Commands | Biometrics.Services | KeepAwake.Services | ScreenOrientation.Services | SplashScreen.Services | TrackingTransparency.Services | StatusBar.Services | SMS.Services

/**
 * Mounts `component` in each window native opens. The component may only
 * require `Services`: a component that needs another service is a type
 * error here until that service is provided.
 *
 * `options.splashScreen` keeps the launch screen up past the first render,
 * until a component returns `SplashScreen.Hide` (see SplashScreen.ts).
 */
export const register = <Name extends string, Props, Model, Msg, Events>(
  component: Component.Members<Name, Props, Model, Msg, Events, Services, NitroUi.Elements, any>,
  props: Component.PropsInput<Props, never, never>,
  options?: { readonly splashScreen?: SplashScreen.Options }
): void => {
  Application.registerRoot((scene) => {
    const controller = new ViewController()
    // The window comes first: nitro-ui only knows the color scheme once the
    // app's first window exists, and the host paints with it from the start.
    const window = new Window(scene, controller)
    // Before the first render, while the launch screen is still up.
    SplashScreen.holdAtLaunch(window, options?.splashScreen)
    ImageHost.setDisplayScale(window.screen.displayScale)
    const environment = NitroEnvironment.fromController(controller)
    // The host paints the root background and default text for the current scheme.
    const made = NitroHost.make(controller.view, controller, environment.colorScheme)
    controller.addOnSizeChangedListener(made.requestLayout)
    const services = Context.make(Renderer.Renderer, { host: made.host }).pipe(
      Context.add(NitroUi.Host, made.operations),
      Context.add(NitroEnvironment.Environment, environment),
      Context.add(Keyboard.KeyboardInsets, {
        current: () => controller.keyboardInset,
        listen: (listener) => controller.addOnKeyboardInsetChangedListener(listener).remove
      })
    )
    Effect.runFork(
      Renderer.mount(component, props, made.root).pipe(
        Effect.tap(() => Effect.sync(signalFirstRender)),
        Effect.andThen(Effect.never),
        Effect.scoped,
        Effect.provide(capabilities),
        Effect.provideContext(services),
        Effect.tapCause(Effect.logError)
      )
    )
    return window
  })
}
