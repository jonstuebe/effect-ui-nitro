import * as NitroApp from "./effect-ui-nitro/NitroApp"
import { Counter } from "./Counter"
import { EnvironmentDemo } from "./demos/Environment"
import { ImageDemo } from "./demos/Image"

const demos = {
  counter: () => NitroApp.register(Counter, {}),
  environment: () => NitroApp.register(EnvironmentDemo, {}),
  image: () => NitroApp.register(ImageDemo, {})
}

// Flip to pick a demo screen. Counter is the default.
const demo: keyof typeof demos = "counter"

demos[demo]()
