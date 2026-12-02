// The environment Subscriptions: a screen that pads itself by the safe-area
// insets, follows light and dark mode, and prints the current values.
import { UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as NitroEnvironment from "../effect-ui-nitro/NitroEnvironment"
import * as NitroUi from "../effect-ui-nitro/NitroUi"

const EnvironmentDemoMessage = UiSchema.TaggedEnum({
  ChangedSafeArea: { insets: NitroEnvironment.EdgeInsetsSchema },
  ChangedColorScheme: { colorScheme: NitroEnvironment.ColorSchemeSchema },
  ChangedWindowSize: { size: NitroEnvironment.SizeSchema }
})

const palettes = {
  light: { page: "#f2f2f7", card: "#ffffff", text: "#000000", secondary: "#6e6e73", accent: "#007aff" },
  dark: { page: "#000000", card: "#1c1c1e", text: "#ffffff", secondary: "#98989f", accent: "#0a84ff" }
} as const

const Row = <Msg>(h: NitroUi.H<Msg>, color: string, label: string, value: string) =>
  h.view.layout({ flexDirection: "row", justifyContent: "space-between", paddingVertical: 6 }).children(
    h.text.typography({ fontSize: 17, color }).children(label),
    h.text.typography({ fontSize: 17, color, fontWeight: "semibold" }).children(value)
  )

export const EnvironmentDemo = NitroUi.component({
  name: "EnvironmentDemo",
  model: Schema.Struct({
    insets: NitroEnvironment.EdgeInsetsSchema,
    colorScheme: NitroEnvironment.ColorSchemeSchema,
    size: NitroEnvironment.SizeSchema
  }),
  message: EnvironmentDemoMessage
}).make({
  init: () => ({
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
    colorScheme: "light" as const,
    size: { width: 0, height: 0 }
  }),
  update: {
    ChangedSafeArea: ($, { insets }) => $.evolve({ insets }),
    ChangedColorScheme: ($, { colorScheme }) => $.evolve({ colorScheme }),
    ChangedWindowSize: ($, { size }) => $.evolve({ size })
  },
  subscriptions: () => [
    NitroEnvironment.onSafeAreaInsets((insets) => EnvironmentDemoMessage.ChangedSafeArea({ insets })),
    NitroEnvironment.onColorScheme((colorScheme) => EnvironmentDemoMessage.ChangedColorScheme({ colorScheme })),
    NitroEnvironment.onWindowSize((size) => EnvironmentDemoMessage.ChangedWindowSize({ size }))
  ],
  view: (h, { insets, colorScheme, size }) => {
    const c = palettes[colorScheme]
    const { top, right, bottom, left } = insets
    return h.view
      .layout({ flex: 1, paddingTop: top, paddingRight: right, paddingBottom: bottom, paddingLeft: left })
      .style({ background: c.accent })
      .children(
        // The accent band around this card is exactly the safe-area inset.
        h.view.layout({ flex: 1, padding: 20, gap: 4 }).style({ background: c.page }).children(
          h.text.typography({ fontSize: 34, fontWeight: "bold", color: c.text }).children("Environment"),
          h.text.typography({ fontSize: 15, color: c.secondary }).children(
            "Padded by the safe area. Colors follow light and dark mode."
          ),
          h.view.layout({ marginTop: 16, padding: 16 }).style({ background: c.card, cornerRadius: 12 }).children(
            Row(h, c.text, "Color scheme", colorScheme),
            Row(h, c.text, "Window", `${Math.round(size.width)} × ${Math.round(size.height)}`),
            Row(h, c.text, "Inset top", String(top)),
            Row(h, c.text, "Inset right", String(right)),
            Row(h, c.text, "Inset bottom", String(bottom)),
            Row(h, c.text, "Inset left", String(left))
          )
        )
      )
  }
})
