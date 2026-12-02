// Bottom tab navigation demo: three native tabs. The selected tab is in the
// root's Model. Home is a child component with its own counter, which keeps
// its count while another tab shows, and a button that asks the root to
// switch to Settings. Settings has a button back to Home.
import { UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Tabs from "../effect-ui-nitro/navigation/Tabs"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import * as Color from "../effect-ui-nitro/Color"

export const AppTab = UiSchema.TaggedEnum({
  Home: {},
  Search: {},
  Settings: {}
})
export type AppTab = typeof AppTab.Type

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg) =>
  h.view
    .layout({ marginTop: 12, paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill })
    .on("press", onPress)
    .children(h.text.typography({ fontSize: 17, color: Color.system.blue }).children(label))

const Screen = <Msg>(h: NitroUi.H<Msg>) =>
  h.view.layout({ flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 24 })

const Title = <Msg>(h: NitroUi.H<Msg>, title: string) =>
  h.text.typography({ fontSize: 28, fontWeight: "bold" }).children(title)

// Home: its own Model, so its count lives in this component, not the root.

const HomeMessage = UiSchema.TaggedEnum({
  ClickedAdd: { amount: Schema.Number },
  ClickedOpenSettings: {}
})

const HomeEvents = UiSchema.TaggedEnum({
  RequestedSettings: {}
})

const Home = NitroUi.component({
  name: "Home",
  model: Schema.Struct({ count: Schema.Number }),
  message: HomeMessage,
  events: HomeEvents
}).make({
  init: () => ({ count: 0 }),
  update: {
    ClickedAdd: ($, { amount }) => $.evolve({ count: (count) => count + amount }),
    ClickedOpenSettings: ($) => $.emit(HomeEvents.RequestedSettings())
  },
  view: (h, model) =>
    Screen(h).children(
      Title(h, "Home"),
      h.text.typography({ fontSize: 64, fontWeight: "bold" }).children(String(model.count)),
      h.view.layout({ flexDirection: "row", gap: 12 }).children(
        Button(h, "−1", HomeMessage.ClickedAdd({ amount: -1 })),
        Button(h, "+1", HomeMessage.ClickedAdd({ amount: 1 }))
      ),
      Button(h, "Open Settings", HomeMessage.ClickedOpenSettings())
    )
})

// The root: owns the selected tab.

const TabsDemoMessage = UiSchema.TaggedEnum({
  SelectedTab: { tab: AppTab },
  RequestedSettingsHome: {},
  ClickedBackToHome: {}
})

export const TabsDemo = NitroUi.component({
  name: "TabsDemo",
  model: Schema.Struct({ tab: AppTab }),
  message: TabsDemoMessage
}).make({
  init: () => ({ tab: AppTab.Home() }),
  update: {
    SelectedTab: ($, { tab }) => $.evolve({ tab }),
    RequestedSettingsHome: ($) => $.evolve({ tab: AppTab.Settings() }),
    ClickedBackToHome: ($) => $.evolve({ tab: AppTab.Home() })
  },
  view: (h, model) =>
    Tabs.view(h, {
      tabs: [AppTab.Home(), AppTab.Search(), AppTab.Settings()],
      selected: model.tab,
      onSelect: (tab) => TabsDemoMessage.SelectedTab({ tab }),
      screens: {
        Home: () => ({
          options: { title: "Home", tabBarIcon: { sfSymbol: "house", android: "ic_tab_home" } },
          content: Home(h, { onEmit: { RequestedSettings: () => TabsDemoMessage.RequestedSettingsHome() } })
        }),
        Search: () => ({
          options: { title: "Search", tabBarIcon: { sfSymbol: "magnifyingglass", android: "ic_tab_search" }, tabBarBadge: 3 },
          content: Screen(h).children(
            Title(h, "Search"),
            h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children("Nothing to search yet.")
          )
        }),
        Settings: () => ({
          options: { title: "Settings", tabBarIcon: { sfSymbol: "gearshape", android: "ic_tab_settings" } },
          content: Screen(h).children(
            Title(h, "Settings"),
            h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(`Selected tab: ${model.tab._tag}`),
            Button(h, "Back to Home", TabsDemoMessage.ClickedBackToHome())
          )
        })
      }
    })
})
