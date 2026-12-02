// Misuses of the tab navigator that must fail tsc. `bunx tsc --noEmit`
// accepts this file only while every `@ts-expect-error` line is an error.
import { UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Tabs from "../effect-ui-nitro/navigation/Tabs"
import type * as NitroUi from "../effect-ui-nitro/NitroUi"

const AppTab = UiSchema.TaggedEnum({
  Home: {},
  Search: { query: Schema.String },
  Settings: {}
})
type AppTab = typeof AppTab.Type

const OtherTab = UiSchema.TaggedEnum({ Profile: {} })

const Msg = UiSchema.TaggedEnum({ SelectedTab: { tab: AppTab } })
type Msg = typeof Msg.Type

declare const h: NitroUi.H<Msg>
declare const content: Tabs.ScreenContent<Msg>
const tabs = [AppTab.Home(), AppTab.Search({ query: "" }), AppTab.Settings()]
const screens = {
  Home: () => ({ options: { title: "Home" }, content }),
  Search: (tab: { readonly query: string }) => ({ options: { title: tab.query }, content }),
  Settings: () => ({ options: {}, content })
}

// The well-typed call compiles.
Tabs.view(h, { tabs, selected: AppTab.Home(), onSelect: (tab) => Msg.SelectedTab({ tab }), screens })

// A tab's params are checked by its constructor.
// @ts-expect-error Search needs a string query
AppTab.Search({ query: 1 })
// @ts-expect-error Search needs its query
AppTab.Search()
// @ts-expect-error there is no Profile tab
AppTab.Profile()

Tabs.view(h, {
  tabs,
  // @ts-expect-error the selected tab must be one of the union's tabs
  selected: OtherTab.Profile(),
  onSelect: (tab) => Msg.SelectedTab({ tab }),
  screens
})

Tabs.view(h, {
  tabs,
  selected: AppTab.Home(),
  // @ts-expect-error onSelect gets an AppTab, which has no `name`
  onSelect: (tab) => Msg.SelectedTab({ tab: tab.name }),
  screens
})

Tabs.view(h, {
  tabs,
  selected: AppTab.Home(),
  // @ts-expect-error onSelect must return the component's message
  onSelect: () => "SelectedTab",
  screens
})

Tabs.view(h, {
  tabs,
  selected: AppTab.Home(),
  onSelect: (tab) => Msg.SelectedTab({ tab }),
  // @ts-expect-error every tab needs a screen: Settings is missing
  screens: { Home: screens.Home, Search: screens.Search }
})

Tabs.view(h, {
  tabs,
  selected: AppTab.Home(),
  onSelect: (tab) => Msg.SelectedTab({ tab }),
  screens: {
    ...screens,
    // @ts-expect-error a screen for a tab that doesn't exist
    Profile: screens.Home
  }
})

Tabs.view(h, {
  tabs,
  selected: AppTab.Home(),
  onSelect: (tab) => Msg.SelectedTab({ tab }),
  screens: {
    ...screens,
    // @ts-expect-error Settings has no `query` param
    Settings: (tab) => ({ options: { title: tab.query }, content })
  }
})

Tabs.view(h, {
  tabs,
  selected: AppTab.Home(),
  onSelect: (tab) => Msg.SelectedTab({ tab }),
  screens: {
    ...screens,
    // @ts-expect-error an SF Symbol name is checked against the SF Symbols list
    Home: () => ({ options: { tabBarIcon: { sfSymbol: "not-a-symbol" } }, content })
  }
})

Tabs.view(h, {
  tabs,
  selected: AppTab.Home(),
  onSelect: (tab) => Msg.SelectedTab({ tab }),
  screens: {
    ...screens,
    // @ts-expect-error a tab title is a string
    Home: () => ({ options: { title: 1 }, content })
  }
})

declare const otherContent: Tabs.ScreenContent<{ readonly _tag: "Other" }>
Tabs.view(h, {
  tabs,
  selected: AppTab.Home(),
  onSelect: (tab) => Msg.SelectedTab({ tab }),
  screens: {
    ...screens,
    // @ts-expect-error content must send this component's messages
    Home: () => ({ options: {}, content: otherContent })
  }
})

Tabs.view(h, {
  tabs,
  selected: AppTab.Home(),
  onSelect: (tab) => Msg.SelectedTab({ tab }),
  screens: {
    ...screens,
    // @ts-expect-error a screen holds an element, not bare text
    Home: () => ({ options: {}, content: "Home" })
  }
})

// @ts-expect-error a tab is a tagged value
Tabs.view(h, { tabs: ["Home"], selected: "Home", onSelect: () => Msg.SelectedTab({ tab: AppTab.Home() }), screens: {} })
