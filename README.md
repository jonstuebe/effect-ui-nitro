# effect-ui-nitro

Prototype: [Effect UI](https://ui.effect.website) components (Elm-style model, messages, update, Commands, Subscriptions) rendered by [nitro-ui](https://github.com/margelo/nitro-ui)'s native UIKit/Android views, with no React.

## How it fits together

- `src/effect-ui-nitro/NitroUi.ts`: the element vocabulary (`h.view`, `h.text`, a `press` event). Prop types come from nitro-ui's own TypeScript types (`layout`, `SharedStyleProps`, `TextProps`).
- `src/effect-ui-nitro/NitroHost.ts`: an Effect UI `Renderer.Host` over nitro-ui's views. It mirrors nitro-ui's React host config: create views, apply nitro-ui's prop setters, keep the layout tree in step, and lay out after each commit. Taps use nitro-ui's `TapGestureRecognizer`.
- `src/effect-ui-nitro/NitroApp.ts`: `register(Component, props)`, which replaces nitro-ui's `registerApp`.
- `src/Counter.ts`: the counter from the Effect UI launch article.
- `src/effect-ui-nitro/elements/Image.ts` and `ImageHost.ts`: `h.image`, nitro-ui's `Image`. Sources: remote `{ uri, sized?, headers? }` (one shared `ImageLoader` per uri, requested at display size through `sized`), a bundled asset (`import icon from "./icon.png"`), an SF Symbol `{ symbol }` (iOS), or a nitro `Image`. Remote and symbol sources fire typed `load` and `error` events. Use `layout.overflow: "hidden"` so `cornerRadius` clips the image. Demo: `src/demos/Image.ts`.
- `src/effect-ui-nitro/elements/ScrollView.ts`/`List.ts` (builders) and `ScrollViewHost.ts`/`ListHost.ts` (`registerElement` hosts, loaded by `NitroApp.ts`):
  - `h.scrollView` (`ScrollView.ts`): nitro-ui's ScrollView + ScrollViewContent. `.scrollProps({ horizontal, showsVerticalScrollIndicator, contentInsetAdjustmentBehavior, ... })`, `.contentLayout(...)`, and a `scroll` event with `{ offset, contentSize, layoutSize }`. nitro-ui has no scroll callback, so the host reads the offset from window frames once per frame while a `scroll` handler is set.
  - `h.list` (`List.ts`): nitro-ui's recycling native ListView. `.items(items, { key, render })`, `.listProps({ estimatedItemSize, contentPadding, endReachedThreshold, refreshing, ... })`, and `endReached` / `refresh` events. Rows are ordinary Effect UI elements; native cells borrow the row views on screen.
- `src/demos/ScrollList.ts`: 200 selectable rows in a list or a scroll view. Flip the const in `src/index.ts` to open it.

## Run

```sh
bun install
bun run nitro-ui ios --device <simulator UDID> --release
```

## Dark mode

nitro-ui colors are fixed RGBA values, so `src/effect-ui-nitro/Color.ts` adds colors that follow light and dark mode, the way CSS `light-dark()` does on the web:

```ts
h.view.style({ background: Color.system.secondaryBackground })
h.text.typography({ color: Color.dynamic("#1d1d1f", "#f5f5f7") })
```

Every prop that takes a color (style, typography, image tint, list refresh tint, screen and tab options) takes a fixed color, `Color.dynamic(light, dark)`, or one of `Color.system.*` (UIKit's semantic colors). The host resolves them for the current scheme before nitro-ui's setters run and repaints them when the scheme changes. The root background and text with no color follow the scheme too. The scheme comes from the window's `NitroEnvironment.Environment`, so a test can fix it.

For anything that isn't a color (a different image or layout in dark mode), subscribe with `NitroEnvironment.onColorScheme` and keep the scheme in the model; `src/demos/Environment.ts` does that.

## Share sheet

nitro-ui has no share API, so `Modules/ShareSheet` is an app-local Nitro module: `UIActivityViewController` on iOS, the `ACTION_SEND` chooser on Android. `src/effect-ui-nitro/Share.ts` wraps it as a `Command.Service`. `NitroApp` provides its live layer, and a test can fake it with `Share.toLayer(...)`:

```ts
ClickedShare: ($) =>
  $.run(Share.make({ url: "https://ui.effect.website" }).pipe(Command.match({
    onSuccess: ({ completed, target }) => Message.CompletedShare({ completed, target }),
    onFailure: ({ reason }) => Message.FailedShare({ reason })
  })))
```

`completed` is false when the person closes the sheet without picking anything. On iOS it's also false when they cancel inside the target (the Mail composer); Android only reports which app they picked. `target` is the `UIActivity.ActivityType` on iOS, and the picked app's package name on Android. `src/demos/Share.ts` shows success, cancel and failure.

## Secure store

Encrypted key-value storage after `expo-secure-store`, in the app-local `Modules/SecureStore`: the Keychain on iOS (generic-password items), and on Android AES-256-GCM under an Android Keystore key, with the ciphertext in a private SharedPreferences file (not the deprecated `EncryptedSharedPreferences`). Values survive app restarts. `src/effect-ui-nitro/SecureStore.ts` wraps it as three `Command.Service`s, `GetItem`, `SetItem` and `DeleteItem`, which `NitroApp` provides, and exports `getItem`, `setItem` and `deleteItem` as plain Effects for use elsewhere:

```ts
ClickedSave: ($) =>
  $.run(SetItem.make({ key: "session.token", value: token }).pipe(Command.match({
    onSuccess: () => Message.SucceededSaveToken(),
    onFailure: ({ code, reason }) => Message.FailedSaveToken({ code, reason })
  })))
```

Keys may hold letters, digits, `.`, `-` and `_`, and values at most 2048 bytes (Expo's documented limit, which Expo only warns about). Failures are a `SecureStoreError` with a `code`: `InvalidKey`, `ValueTooLarge`, `AuthenticationCancelled`, `AuthenticationUnavailable`, `AuthenticationFailed` or `Failed`. `GetItem` succeeds with `null` when there's no value.

Options follow Expo: `keychainService` groups entries, `keychainAccessible` sets the iOS `kSecAttrAccessible` (Android ignores it), and `requireAuthentication` (`"biometry"` or `"deviceCredentials"`) protects an entry with Face ID, Touch ID or the passcode on iOS and BiometricPrompt on Android, with `authenticationPrompt` as the prompt's message. iOS prompts only to read or overwrite a protected entry; Android prompts for every read and write. `deviceCredentials` needs Android 11. Changing the enrolled biometrics invalidates a `biometry` entry: it then reads as `null`. `src/demos/SecureStore.ts` shows each path.

## Not done yet

The app opens on a list of every demo (`src/Demos.ts`). Stack Navigation and Tabs have their own navigators, so they open as sheets.

Android builds and runs (`bun run nitro-ui android --device <adb serial>` with `bun run start`), with these gaps: the text-input native module is an empty stub there (no secure entry, keyboard type, return key or focus/blur/submit events), SF Symbol icons don't show, and accessibility taps only register once per button.

There's no split-view navigator or glass, and Effect UI DevTools and Play tests aren't wired up.
