// Type-level checks for h.scrollView and h.list. `bunx tsc --noEmit` must
// accept this file: each @ts-expect-error marks a misuse that must not compile.
import type * as NitroUi from "../effect-ui-nitro/NitroUi"

type Msg =
  | { readonly _tag: "Scrolled"; readonly y: number }
  | { readonly _tag: "ReachedEnd"; readonly itemCount: number }
  | { readonly _tag: "Tapped"; readonly id: string }
  | { readonly _tag: "Refreshed" }

declare const h: NitroUi.H<Msg>
interface Item {
  readonly id: string
  readonly label: string
}
declare const items: ReadonlyArray<Item>

// --- scrollView ---------------------------------------------------------

h.scrollView
  .layout({ flex: 1 })
  .contentLayout({ padding: 16, gap: 8 })
  .scrollProps({
    horizontal: false,
    showsVerticalScrollIndicator: false,
    contentInsetAdjustmentBehavior: "never"
  })
  .on("scroll", ({ offset, contentSize, layoutSize }) => ({
    _tag: "Scrolled",
    y: offset.y + contentSize.height - layoutSize.height
  }))
  .children(h.view, h.text("hello"))

// @ts-expect-error the payload has no offset.z
h.scrollView.on("scroll", ({ offset }) => ({ _tag: "Scrolled", y: offset.z }))

// @ts-expect-error the handler must return a Msg
h.scrollView.on("scroll", ({ offset }) => ({ _tag: "Scrolled", y: String(offset.y) }))

// @ts-expect-error endReached is a list event
h.scrollView.on("endReached", { _tag: "Refreshed" })

// @ts-expect-error not one of nitro-ui's ContentInsetAdjustmentBehavior values
h.scrollView.scrollProps({ contentInsetAdjustmentBehavior: "sometimes" })

// @ts-expect-error horizontal is a boolean
h.scrollView.scrollProps({ horizontal: "yes" })

// @ts-expect-error a scroll view can't hold bare text
h.scrollView.children("text goes in h.text")

// @ts-expect-error a plain view has no scroll event
h.view.on("scroll", { _tag: "Refreshed" })

// --- list ---------------------------------------------------------------

h.list
  .layout({ flex: 1 })
  .listProps({
    estimatedItemSize: 44,
    contentPadding: { top: 8, bottom: 34 },
    showsVerticalScrollIndicator: false,
    endReachedThreshold: 5,
    refreshing: false,
    refreshTintColor: "#007aff"
  })
  .on("endReached", ({ itemCount }) => ({ _tag: "ReachedEnd", itemCount }))
  .on("refresh", { _tag: "Refreshed" })
  .on("press", { _tag: "Refreshed" })
  .items(items, {
    key: (item) => item.id,
    render: (item, index) =>
      h.view.on("press", { _tag: "Tapped", id: item.id }).children(h.text(`${index}: ${item.label}`))
  })

// @ts-expect-error endReached reports itemCount, not index
h.list.on("endReached", ({ index }) => ({ _tag: "ReachedEnd", itemCount: index }))

// @ts-expect-error the list has no scroll event
h.list.on("scroll", { _tag: "Refreshed" })

// @ts-expect-error estimatedItemSize is a number of points
h.list.listProps({ estimatedItemSize: "big" })

// @ts-expect-error contentPadding edges are numbers
h.list.listProps({ contentPadding: { top: "8" } })

// @ts-expect-error not a nitro-ui List prop
h.list.listProps({ inverted: true })

h.list.items(items, {
  // @ts-expect-error keys are strings
  key: (item) => item.label.length,
  render: () => h.view
})

h.list.items(items, {
  key: (item) => item.id,
  // @ts-expect-error item is an Item, which has no title
  render: (item) => h.text(item.title)
})

h.list.items(items, {
  key: (item) => item.id,
  // @ts-expect-error a row is an element, not bare text
  render: (item) => item.label
})

h.list.items(items, {
  key: (item) => item.id,
  // @ts-expect-error a row's handlers must send this component's Msg
  render: (item) => h.view.on("press", { _tag: "Unknown", id: item.id })
})

// @ts-expect-error rows come from items(); a list has no children()
h.list.children(h.view)
