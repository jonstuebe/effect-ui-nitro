import * as NitroApp from "./effect-ui-nitro/NitroApp"
import { Counter } from "./Counter"
import { EnvironmentDemo } from "./demos/Environment"
import { ImageDemo } from "./demos/Image"
import { ScrollList } from "./demos/ScrollList"
import { StackNavigation } from "./demos/StackNavigation"
import { TabsDemo } from "./demos/Tabs"
import { SignIn } from "./demos/TextInput"

const demos = {
  counter: () => NitroApp.register(Counter, {}),
  environment: () => NitroApp.register(EnvironmentDemo, {}),
  image: () => NitroApp.register(ImageDemo, {}),
  scrollList: () => NitroApp.register(ScrollList, {}),
  stack: () => NitroApp.register(StackNavigation, {}),
  tabs: () => NitroApp.register(TabsDemo, {}),
  textInput: () => NitroApp.register(SignIn, {})
}

// Flip to pick a demo screen. Counter is the default.
const demo: keyof typeof demos = "counter"

demos[demo]()
