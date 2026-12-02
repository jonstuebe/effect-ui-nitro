// A typed native bottom tab navigator for Effect UI on nitro-ui.
//
// The tabs are a tagged union (a `UiSchema.TaggedEnum`, `Schema.TaggedUnion`
// or `Data.TaggedEnum`), and the selected tab lives in the parent's Model.
// A tap in the native tab bar is reported through `onSelect` as the tapped
// tab's value, and a tab the Model selects is selected natively. Every tab's
// screen stays mounted, so each tab's components keep their state while
// another tab shows.
//
// ```ts
// const AppTab = UiSchema.TaggedEnum({ Home: {}, Search: {}, Settings: {} })
//
// Tabs.view(h, {
//   tabs: [AppTab.Home(), AppTab.Search(), AppTab.Settings()],
//   selected: model.tab,
//   onSelect: (tab) => AppMessage.SelectedTab({ tab }),
//   screens: {
//     Home: () => ({ options: { title: "Home", icon: { sfSymbol: "house" } }, content: Home(h, {}) }),
//     Search: () => ({ options: { title: "Search", icon: { sfSymbol: "magnifyingglass" } }, content: ... }),
//     Settings: () => ({ options: { title: "Settings", icon: { sfSymbol: "gear" } }, content: ... })
//   }
// })
// ```
import { View } from "@effect/ui"
import type { TabNavigationOptions } from "nitro-ui-navigation"
import type { NitroNode } from "../NitroHost"
import * as NitroUi from "../NitroUi"
import { type NativeTabOptions, type SelectTabPayload, tabScreenTag, tabsTag } from "./TabsHost"
import type { Themed } from "../Color"

/** A tab: any member of a tagged union. A tab's identity is its `_tag`. */
export interface Tab {
  readonly _tag: string
}

/**
 * A tab's native options, typed from nitro-ui-navigation's
 * `TabNavigationOptions`: `title`, `tabBarIcon` (an image, or
 * `{ sfSymbol }` with a checked SF Symbol name) and `tabBarBadge`. `lazy`
 * isn't offered: every screen is mounted so it keeps its state.
 */
export type TabOptions = Omit<TabNavigationOptions, "lazy" | "tabBarIcon"> & {
  readonly tabBarIcon?: TabIcon
}

type SFSymbolIcon = Extract<NonNullable<TabNavigationOptions["tabBarIcon"]>, { sfSymbol: unknown }>

/**
 * A tab icon: an image on both platforms, or an SF Symbol on iOS with an
 * optional `android` drawable resource name (in android/app/src/main/res/
 * drawable). SF Symbols don't exist on Android.
 */
export type TabIcon =
  | Exclude<NonNullable<TabNavigationOptions["tabBarIcon"]>, SFSymbolIcon>
  | (SFSymbolIcon & { readonly android?: string })

/** The events of the `navTabs` element. */
export interface TabsEvents {
  /** The user tapped a tab in the native tab bar. */
  readonly selectTab: SelectTabPayload
}

/** A child a tab screen holds: elements and components, never bare text. */
export type ScreenContent<Msg> =
  | View.Element<Msg, unknown>
  | View.Child<Msg, unknown>
  | View.ElementBuilder<Msg, unknown, any, any>

/** The `navTabs` element: the native tab bar controller. */
export class TabsElement<
  out Msg,
  out R = never,
  in out E = TabsEvents,
  out Tag extends string = string
> extends View.ElementBuilder<Msg, R, E, NitroNode, Tag> {
  declare readonly "~With"?: TabsElement<Msg, R | this["~Add"], E, Tag>

  selectedIndex(index: number): this {
    return this.prop("selectedIndex", index)
  }

  children(...screens: ReadonlyArray<TabScreenElement<Msg, any, any, any>>): this {
    return View.withNoTextContent(this, screens, NitroUi.vocabulary)
  }
}

/** The `navTabScreen` element: one tab's view controller. */
export class TabScreenElement<
  out Msg,
  out R = never,
  in out E = {},
  out Tag extends string = string
> extends View.ElementBuilder<Msg, R, E, NitroNode, Tag> {
  declare readonly "~With"?: TabScreenElement<Msg, R | this["~Add"], E, Tag>

  options(options: Themed<TabOptions>, fallbackTitle: string): this {
    const icon = options.tabBarIcon
    const native: NativeTabOptions = {
      title: options.title ?? fallbackTitle,
      sfSymbol: icon !== undefined && "sfSymbol" in icon ? icon.sfSymbol : undefined,
      image: icon !== undefined && "sfSymbol" in icon ? undefined : icon,
      androidResource: icon !== undefined && "sfSymbol" in icon ? icon.android : undefined,
      badge: options.tabBarBadge?.toString()
    }
    return this.prop("tabOptions", native)
  }

  children(content: ScreenContent<Msg>): this {
    return View.withNoTextContent(this, [content], NitroUi.vocabulary)
  }
}

/** What a tab shows: its native options and its content. */
export interface TabScreen<Msg> {
  readonly options: TabOptions
  readonly content: ScreenContent<Msg>
}

/** One screen per tab, by tag, so a missing or unknown tab fails to compile. */
export type Screens<T extends Tab, Msg> = {
  readonly [K in T["_tag"]]: (tab: Extract<T, { readonly _tag: K }>) => TabScreen<Msg>
}

export interface Options<T extends Tab, Msg> {
  /** The tabs in tab bar order, with their current values. One per tag. */
  readonly tabs: ReadonlyArray<T>
  /** The selected tab, from the Model. */
  readonly selected: NoInfer<T>
  /** The message for a tap on a tab in the native tab bar. */
  readonly onSelect: (tab: NoInfer<T>) => Msg
  /** Each tab's options and content. */
  readonly screens: Screens<NoInfer<T>, Msg>
}

/**
 * The native bottom tab navigator. It needs the whole screen it's placed in:
 * it fills its parent (`flex: 1`).
 */
export const view = <Msg, T extends Tab>(
  _h: NitroUi.H<Msg>,
  options: Options<T, Msg>
): TabsElement<Msg> => {
  const { tabs, selected, onSelect, screens } = options
  const seen = new Set<string>()
  for (const tab of tabs) {
    if (seen.has(tab._tag)) throw new Error(`Tabs: the tab "${tab._tag}" is listed twice`)
    seen.add(tab._tag)
  }
  const selectedIndex = tabs.findIndex((tab) => tab._tag === selected._tag)
  if (selectedIndex === -1) throw new Error(`Tabs: the selected tab "${selected._tag}" isn't in tabs`)
  const children = tabs.map((tab) => {
    const screen = (screens as unknown as Record<string, (tab: T) => TabScreen<Msg>>)[tab._tag]!(tab)
    return new TabScreenElement<Msg>(tabScreenTag)
      .key(tab._tag)
      .options(screen.options, tab._tag)
      .children(screen.content)
  })
  return new TabsElement<Msg>(tabsTag)
    .selectedIndex(selectedIndex)
    .on("selectTab", ({ index }) => {
      const tab = tabs[index]
      return tab === undefined ? undefined : onSelect(tab)
    })
    .children(...children)
}
