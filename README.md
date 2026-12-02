# effect-ui-nitro

Prototype: [Effect UI](https://ui.effect.website) components (Elm-style model, messages, update, Commands, Subscriptions) rendered by [nitro-ui](https://github.com/margelo/nitro-ui)'s native UIKit/Android views, with no React.

## How it fits together

- `src/effect-ui-nitro/NitroUi.ts`: the element vocabulary (`h.view`, `h.text`, a `press` event). Prop types come from nitro-ui's own TypeScript types (`layout`, `SharedStyleProps`, `TextProps`).
- `src/effect-ui-nitro/NitroHost.ts`: an Effect UI `Renderer.Host` over nitro-ui's views. It mirrors nitro-ui's React host config: create views, apply nitro-ui's prop setters, keep the layout tree in step, and lay out after each commit. Taps use nitro-ui's `TapGestureRecognizer`.
- `src/effect-ui-nitro/NitroApp.ts`: `register(Component, props)`, which replaces nitro-ui's `registerApp`.
- `src/Counter.ts`: the counter from the Effect UI launch article.
- `src/effect-ui-nitro/elements/`: elements beyond `view`/`text`, each an `ElementExtension` that NitroHost dispatches to by tag (`extensions.ts`).
  - `h.scrollView` (`ScrollView.ts`): nitro-ui's ScrollView + ScrollViewContent. `.scrollProps({ horizontal, showsVerticalScrollIndicator, contentInsetAdjustmentBehavior, ... })`, `.contentLayout(...)`, and a `scroll` event with `{ offset, contentSize, layoutSize }`. nitro-ui has no scroll callback, so the host reads the offset from window frames once per frame while a `scroll` handler is set.
  - `h.list` (`List.ts`): nitro-ui's recycling native ListView. `.items(items, { key, render })`, `.listProps({ estimatedItemSize, contentPadding, endReachedThreshold, refreshing, ... })`, and `endReached` / `refresh` events. Rows are ordinary Effect UI elements; native cells borrow the row views on screen.
- `src/demos/ScrollList.ts`: 200 selectable rows in a list or a scroll view. Flip the const in `src/index.ts` to open it.

## Run

```sh
bun install
bun run nitro-ui ios --device <simulator UDID> --release
```

## Not done yet

Only `view` and `text` exist so far. There's no `TextInput`, `Image`, navigation or glass yet, and no safe-area, keyboard or color-scheme Subscriptions. Debug or dev-server reload hasn't been tried, and neither has Android. Effect UI DevTools and Play tests aren't wired up.
