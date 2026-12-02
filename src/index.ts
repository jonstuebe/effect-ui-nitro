import * as NitroApp from "./effect-ui-nitro/NitroApp"
import { Counter } from "./Counter"
import { EnvironmentDemo } from "./demos/Environment"

// Flip to pick a demo. Counter is the default.
const demo = "counter" as "counter" | "environment"

if (demo === "environment") NitroApp.register(EnvironmentDemo, {})
else NitroApp.register(Counter, {})
