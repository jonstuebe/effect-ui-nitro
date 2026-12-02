import * as NitroApp from "./effect-ui-nitro/NitroApp"
import { Counter } from "./Counter"
import { ScrollList } from "./demos/ScrollList"

// Flip to pick the demo the app opens.
const demo = "counter" as "counter" | "scrollList"

if (demo === "scrollList") NitroApp.register(ScrollList, {})
else NitroApp.register(Counter, {})
