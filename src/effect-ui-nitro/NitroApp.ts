// Runs an Effect UI root component in every nitro-ui window, in place of
// nitro-ui's React `registerApp`.
import { type Component, Renderer } from "@effect/ui"
import { Context, Effect } from "effect"
import { Application, ViewController, Window } from "nitro-ui-renderer"
import * as Keyboard from "./Keyboard"
import * as NitroEnvironment from "./NitroEnvironment"
import * as NitroHost from "./NitroHost"
import * as ImageHost from "./elements/ImageHost"
import "./elements/ListHost"
import "./elements/ScrollViewHost"
import "./elements/TextInputHost"
import * as NitroUi from "./NitroUi"

/**
 * Mounts `component` in each window native opens. The component may only
 * require `NitroUi.Host`: a component that needs another service is a type
 * error here until that service is provided.
 */
export const register = <Name extends string, Props, Model, Msg, Events>(
  component: Component.Members<Name, Props, Model, Msg, Events, NitroUi.Host, NitroUi.Elements, any>,
  props: Component.PropsInput<Props, never, never>
): void => {
  Application.registerRoot((scene) => {
    const controller = new ViewController()
    // The window comes first: nitro-ui only knows the color scheme once the
    // app's first window exists, and the host paints with it from the start.
    const window = new Window(scene, controller)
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
        Effect.andThen(Effect.never),
        Effect.scoped,
        Effect.provideContext(services),
        Effect.tapCause(Effect.logError)
      )
    )
    return window
  })
}
