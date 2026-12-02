import * as NitroApp from "./effect-ui-nitro/NitroApp"
import { Counter } from "./Counter"
import { EnvironmentDemo } from "./demos/Environment"
import { ImageDemo } from "./demos/Image"
import { ScrollList } from "./demos/ScrollList"
import { TabsDemo } from "./demos/Tabs"

const demos = {
  counter: () => NitroApp.register(Counter, {}),
  environment: () => NitroApp.register(EnvironmentDemo, {}),
  image: () => NitroApp.register(ImageDemo, {}),
  scrollList: () => NitroApp.register(ScrollList, {}),
  tabs: () => NitroApp.register(TabsDemo, {})
}

// Flip to pick a demo screen. Counter is the default.
const demo: keyof typeof demos = "counter"

demos[demo]()
