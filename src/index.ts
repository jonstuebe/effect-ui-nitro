import * as NitroApp from "./effect-ui-nitro/NitroApp"
import { Demos } from "./Demos"

// A list of every demo. Each demo is also its own component in src/demos/
// (and src/Counter.ts), which you can register here directly instead.
// It holds the splash until Demos hides it (see the Splash Screen demo), or
// for 10 seconds at most.
NitroApp.register(Demos, {}, { splashScreen: { preventAutoHide: true, timeout: "10 seconds" } })
