import * as NitroApp from "./effect-ui-nitro/NitroApp"
import { Counter } from "./Counter"
import { SignIn } from "./demos/TextInput"

const demo = "counter" as "counter" | "textInput"

if (demo === "textInput") NitroApp.register(SignIn, {})
else NitroApp.register(Counter, {})
