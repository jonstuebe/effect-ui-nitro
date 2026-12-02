import * as NitroApp from "./effect-ui-nitro/NitroApp"
import { Counter } from "./Counter"
import { StackNavigation } from "./demos/StackNavigation"

const demo = "stack" as "counter" | "stack"

if (demo === "stack") NitroApp.register(StackNavigation, {})
else NitroApp.register(Counter, {})
