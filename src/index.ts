import * as NitroApp from "./effect-ui-nitro/NitroApp"
import { Counter } from "./Counter"
import { ImageDemo } from "./demos/Image"

const demos = {
  counter: () => NitroApp.register(Counter, {}),
  image: () => NitroApp.register(ImageDemo, {})
}

// Flip to pick a demo screen.
const demo: keyof typeof demos = "counter"

demos[demo]()
