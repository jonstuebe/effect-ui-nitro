import * as NitroApp from "./effect-ui-nitro/NitroApp"
import { Counter } from "./Counter"
import { TabsDemo } from "./demos/Tabs"

// Flip to pick a demo. Counter is the default.
const demo = "Counter" as "Counter" | "Tabs"

if (demo === "Tabs") NitroApp.register(TabsDemo, {})
else NitroApp.register(Counter, {})
