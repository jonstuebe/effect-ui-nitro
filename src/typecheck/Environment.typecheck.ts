// Type checks for the environment Subscriptions. `bunx tsc --noEmit` must
// accept this file: each `@ts-expect-error` line has to be an error.
import { Subscription, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as NitroEnvironment from "../effect-ui-nitro/NitroEnvironment"

const Message = UiSchema.TaggedEnum({
  ChangedSafeArea: { insets: NitroEnvironment.EdgeInsetsSchema },
  ChangedColorScheme: { colorScheme: NitroEnvironment.ColorSchemeSchema },
  ChangedWidth: { width: Schema.Number }
})

// The payloads are nitro-ui's types.
NitroEnvironment.onSafeAreaInsets((insets) => Message.ChangedWidth({ width: insets.top + insets.bottom }))
NitroEnvironment.onWindowSize((size) => Message.ChangedWidth({ width: size.width }))
NitroEnvironment.onColorScheme((scheme) => {
  const s: "light" | "dark" = scheme
  return Message.ChangedColorScheme({ colorScheme: s })
})

// @ts-expect-error EdgeInsets has no `vertical`
NitroEnvironment.onSafeAreaInsets((insets) => Message.ChangedWidth({ width: insets.vertical }))

// @ts-expect-error a color scheme is not a number
NitroEnvironment.onColorScheme((scheme) => Message.ChangedWidth({ width: scheme }))

// @ts-expect-error there's no "auto" color scheme to compare against: it's only an override
NitroEnvironment.onColorScheme((scheme) => scheme === "auto")

// @ts-expect-error a Size isn't EdgeInsets
NitroEnvironment.onWindowSize((size) => Message.ChangedSafeArea({ insets: size }))

// @ts-expect-error a fixed environment takes nitro-ui's color scheme names only
NitroEnvironment.fixed({ colorScheme: "sepia" })

// A Subscription's message must be the component's message: `subscriptions`
// returns Subscriptions of the component's Msg.
const WrongMessage = UiSchema.TaggedEnum({ ChangedWidth: { width: Schema.Number } })
export const ok: Subscription.Subscription<typeof WrongMessage.Type> = NitroEnvironment.onWindowSize(
  ({ width }) => WrongMessage.ChangedWidth({ width })
)
// @ts-expect-error ChangedColorScheme isn't one of WrongMessage's messages
export const wrong: Subscription.Subscription<typeof WrongMessage.Type> = NitroEnvironment.onColorScheme(
  (colorScheme) => Message.ChangedColorScheme({ colorScheme })
)
