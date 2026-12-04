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

## Module lifecycle hooks

A module installs with `bun add` (or a folder in `Modules/`) and `bun install`, with no edits to `ios/NitroUI/AppDelegate.swift`, `SceneDelegate.swift` or `Info.plist`. It's the iOS side of nitro-ui's Android `nitroUI.android.activityInitializer`, after Expo's `ExpoAppDelegateSubscriber`, and a prototype of what nitro-ui could build in.

`Modules/AppLifecycle` has three Swift targets. `NitroLifecycleHooks` defines the protocols `NitroAppDelegateSubscriber` and `NitroSceneDelegateSubscriber`, whose methods are all optional. `NitroLifecycle` has the forwarding delegates `NitroLifecycleAppDelegate` and `NitroLifecycleSceneDelegate`, which the app's `AppDelegate` and `SceneDelegate` subclass. `AppLifecycle` is a small HybridObject that lists the subscribers for JavaScript (Nitrogen won't generate a module without one). Each UIKit call goes to every subscriber, then to nitro-ui's own delegate. A module declares its subscribers, and the Info.plist keys it needs, in its `package.json`:

```json
"dependencies": { "app-applifecycle": "workspace:*" },
"nitroUI": {
  "ios": {
    "appDelegateSubscribers": ["ScreenOrientationAppDelegateSubscriber"],
    "sceneDelegateSubscribers": ["ScreenOrientationSceneDelegateSubscriber"],
    "infoPlist": { "UISupportedInterfaceOrientations~iphone": ["UIInterfaceOrientationPortrait"] }
  }
}
```

Each name is a public Swift class in the module that conforms to the protocol and has a public `init()`. `swiftModule` defaults to the module's `nitro.json` `apple.moduleName`, the module to import. The module's `Package.swift` depends on `.package(path: "../app-applifecycle")` and adds `.product(name: "NitroLifecycleHooks", package: "app-applifecycle")` to its Swift target. `NitroLifecycleHooks` is plain Swift with no C++ interop on purpose: a Nitro module that imports another Nitro module's Swift target sees both modules' generated `margelo.nitro` C++ types and fails to compile.

```swift
public import NitroLifecycleHooks
public import UIKit

public final class ScreenOrientationSceneDelegateSubscriber: NitroSceneDelegateSubscriber {
  public init() {}
  public func supportedInterfaceOrientations(for windowScene: UIWindowScene) -> UIInterfaceOrientationMask? {
    ScreenOrientationDelegate.lockMask
  }
}
```

`bun install` runs `bun run prepare:native`: `nitro-ui prepare`, then `scripts/nitro-hooks.ts`, which reads `nitroUI.ios` from the same packages `nitro-ui prepare` links (the app's dependencies with a `nitro.json`, and `app.json`'s `modules`) and:

- writes `ios/NitroUI/NitroUILifecycleSubscribers.generated.swift`, the imports and the subscriber lists, sorted by package name, then in each package's order. The app target compiles every file in `ios/NitroUI`, and the forwarding delegates find the generated class by name, so neither delegate lists anything. The file is committed, so a dependency that starts hooking the app shows in review; don't edit it.
- adds each `infoPlist` key the app's `Info.plist` lacks, appends missing items to an array that's there, and adds missing keys to a dictionary that's there. It never changes a value; a different one is kept and printed as a note. It edits with `plutil`, which rewrites the file with sorted keys.

Running it again changes nothing. `bun run hooks:check` changes nothing and exits 1 when the generated file or the Info.plist is out of date.

How several subscribers' answers combine, in the generated order:

- `willFinishLaunching`, `didFinishLaunching`: `false` if any subscriber returns `false` (nitro-ui's answer counts too).
- `open url`, `continue userActivity`: `true` if any subscriber returns `true`. Only the subscriber that handles the activity should call `restorationHandler`.
- `supportedInterfaceOrientations`, app and scene: the first non-nil answer wins; with none, the Info.plist's set, which is what UIKit uses when no delegate answers.

NitroUI apps use scenes, so UIKit doesn't call the app delegate's lifecycle methods; the app subscribers' `applicationDidBecomeActive`, `WillResignActive`, `DidEnterBackground` and `WillEnterForeground` come from the `UIApplication` notifications instead, once for the app as a whole. URLs and user activities come to the scene: a URL that launches the app is in `willConnectTo`'s `connectionOptions.urlContexts`, and later ones arrive in `openURLContexts`. On Android, a module's Kotlin compiles into nitro-ui's runtime library rather than its own Gradle library, so a module can't ship an `AndroidManifest.xml` to merge yet; its manifest entries stay in `android/app/src/main/AndroidManifest.xml`.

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

## Clipboard

nitro-ui has no clipboard API, so `Modules/Clipboard` is an app-local Nitro module modelled on `expo-clipboard`: `UIPasteboard.general` on iOS, `ClipboardManager` on Android. `src/effect-ui-nitro/Clipboard.ts` wraps each action as a `Command.Service` (`SetString`, `GetString`, `HasString`, `SetUrl`, `GetUrl`, `HasUrl`, `GetImage`, `HasImage`), failing with `ClipboardFailed`, and changes as the `Clipboard.onChange` Subscription. `NitroApp` provides `Clipboard.layer`. The same actions are plain Effects (`Clipboard.getString`, `Clipboard.setString(text)`...) for use inside other Effects:

```ts
ClickedCopy: ($) =>
  $.run(Clipboard.SetString.make({ text: "Hello" }).pipe(Command.match({
    onSuccess: () => Message.Copied(),
    onFailure: ({ reason }) => Message.FailedCopy({ reason })
  }))),

subscriptions: () => [Clipboard.onChange((contentTypes) => Message.ChangedClipboard({ contentTypes }))]
```

The `Has*` checks and `onChange` read only what kinds of content the clipboard holds (`"plain-text"`, `"url"`, `"image"`), so they don't show iOS's "pasted from" banner or Android 12's paste toast; the `Get*` reads do. iOS reports another app's change when this app becomes active again; Android 10 and later report changes only while the app has focus, and return no clip while it doesn't. Android has no URL type of its own: `SetUrl` writes a clip with both text and a URI, and `HasUrl` is true for a URI clip or, on Android 12 and later, text the system classified as a URL. Image sizes are in points on iOS and pixels on Android. Copying images, HTML and Expo's paste button aren't ported. `src/demos/Clipboard.ts` shows each action, a typed failure and the change count.
## File system

`Modules/FileSystem` is an app-local Nitro module modelled on `expo-file-system`: `FileManager` and `URLSession` on iOS, `java.nio.file` and `HttpURLConnection` on Android. Paths are `file://` URIs, as in Expo, rooted at `Paths.document` (kept until the app deletes them) and `Paths.cache` (the system may clear it). `src/effect-ui-nitro/FileSystem.ts` exposes each operation twice: as a plain Effect (`readText`, `writeText`, `getInfo`, `remove`, `makeDirectory`, `list`, `copy`, `move`, `download`) for other Effects to build on, and as a `Command.Service` (`ReadFile`, `WriteFile`, `GetInfo`, `DeleteFile`, `MakeDirectory`, `ListDirectory`, `CopyFile`, `MoveFile`, `DownloadFile`) for a component to issue. `NitroApp` provides the Commands' layer.

```ts
// In a component
ClickedSave: ($) =>
  $.run(WriteFile.make({ uri: Paths.join(Paths.document, "note.txt"), contents: $.model.text }).pipe(Command.match({
    onSuccess: (uri) => Message.SucceededWriteFile({ uri }),
    onFailure: (error) => Message.FailedWriteFile({ reason: error.message })
  })))

// As a building block: keep a downloaded file, replacing an older copy
const saveAvatar = (url: string) => {
  const dir = Paths.join(Paths.document, "avatars")
  return makeDirectory(dir, { intermediates: true }).pipe(
    Effect.andThen(download(url, Paths.join(dir, "me.jpg"), { overwrite: true }))
  )
}
```

Failures are typed: `FileNotFound` (nothing there, or the directory it goes in is missing), `FileAlreadyExists` (a destination is taken and `overwrite` isn't set), `FilePermissionDenied` (outside the sandbox, or read-only), `NetworkError` (with `status` for a non-2xx answer) and `FileSystemFailed` for the rest. `getInfo` on a missing path succeeds with `exists: false`. Writes replace files atomically on both platforms. `modificationTime` is in milliseconds, as JavaScript dates are. `src/demos/FileSystem.ts` exercises every operation and each failure.
## Secure store

Encrypted key-value storage after `expo-secure-store`, on the [`nitro-keychain`](https://github.com/DorianMazur/nitro-keychain) package (a NitroUI port of `react-native-keychain` with the same storage format): the Keychain on iOS (generic-password items), and on Android AES-GCM under an Android Keystore key, with the ciphertext in the package's `RN_KEYCHAIN` DataStore. Values survive app restarts. The package stores a username and password per service, so each key is its own service, `<keychainService>:<key>`, with the value as the password and a fixed username. It replaced the app-local `Modules/SecureStore`, whose storage format was different: values saved before the switch can't be read and read as `null`. `src/effect-ui-nitro/SecureStore.ts` wraps it as three `Command.Service`s, `GetItem`, `SetItem` and `DeleteItem`, which `NitroApp` provides, and exports `getItem`, `setItem` and `deleteItem` as plain Effects for use elsewhere:

```ts
ClickedSave: ($) =>
  $.run(SetItem.make({ key: "session.token", value: token }).pipe(Command.match({
    onSuccess: () => Message.SucceededSaveToken(),
    onFailure: ({ code, reason }) => Message.FailedSaveToken({ code, reason })
  })))
```

Keys may hold letters, digits, `.`, `-` and `_`, and values at most 2048 bytes (Expo's documented limit, which Expo only warns about). Failures are a `SecureStoreError` with a `code`: `InvalidKey`, `ValueTooLarge`, `AuthenticationCancelled`, `AuthenticationUnavailable`, `AuthenticationFailed` or `Failed`. `GetItem` succeeds with `null` when there's no value.

Options follow Expo: `keychainService` groups entries, `keychainAccessible` sets the iOS `kSecAttrAccessible` (default `whenUnlocked`, also on an overwrite; Android ignores it; `always` and `alwaysThisDeviceOnly` are stored as their after-first-unlock forms), and `requireAuthentication` protects an entry, mapped to the package's `accessControl`: `"biometry"` is `BiometryCurrentSet` (Face ID or Touch ID; Class 3 biometrics on Android) and `"deviceCredentials"` is `BiometryCurrentSetOrDevicePasscode`. `authenticationPrompt` is the prompt's reason on iOS and its title on Android. A write first checks the method is available (`getSupportedBiometryType`, `isPasscodeAuthAvailable`, which are also `canUseBiometricAuthentication` and `canUseDeviceCredentialsAuthentication`) and fails with `AuthenticationUnavailable` if not. iOS prompts only to read a protected entry (an overwrite replaces it without one); Android prompts for every protected read and write. Below Android 11 `deviceCredentials` accepts biometrics only. Changing the enrolled biometrics invalidates a `biometry` entry: it then reads as `null` (on Android the entry is deleted when that's found). The package's `KeychainError` codes map onto ours: `E_AUTH_CANCELED` is `AuthenticationCancelled`; `E_PASSCODE_NOT_SET` and the biometrics not-enrolled and unavailable codes are `AuthenticationUnavailable`; `E_AUTH_ERROR`, lockouts, timeouts and `E_AUTH_INTERACTION_NOT_ALLOWED` are `AuthenticationFailed`; anything else is `Failed`, with the package's code at the start of the reason. On the iOS simulator the Keychain needs the app's entitlements, which `nitro-ui ios` builds without signing; `ios/NitroUI.entitlements` and the `ios/scripts/simulated-entitlements.sh` build phase embed them (otherwise every call fails with `Failed` and `[E_INVALID_PARAMETERS]`, `errSecMissingEntitlement`). `src/demos/SecureStore.ts` shows each path.

## Permissions

nitro-ui has no permissions API, so `Modules/Permissions` is an app-local Nitro module modelled on Expo's `getPermissionsAsync` / `requestPermissionsAsync` and react-native-permissions: each framework's own authorization API on iOS (AVFoundation, Photos, Core Location, UserNotifications), and runtime permissions through the Activity's result registry on Android. `src/effect-ui-nitro/Permissions.ts` wraps it as the `Get`, `Request` and `OpenSettings` Commands, failing with `PermissionFailed`, and the `Permissions.onChange` Subscription. Each takes a `PermissionKind` (`"camera"`, `"microphone"`, `"media-library"`, `"media-library-write-only"`, `"location-foreground"`, `"location-background"`, `"notifications"`) and returns the shared `PermissionResponse` (`src/effect-ui-nitro/Permission.ts`). `NitroApp` provides `Permissions.layer`. A capability that needs a permission builds on the plain Effects (`Permissions.get(kind)`, `Permissions.request(kind)`, `Permissions.openSettings`) rather than writing its own:

```ts
ClickedRequest: ($) =>
  $.run(Permissions.Request.make({ kind: "camera" }).pipe(Command.match({
    onSuccess: ({ granted, canAskAgain }) => Message.GotCamera({ granted, canAskAgain }),
    onFailure: ({ reason }) => Message.Failed({ reason })
  }))),

subscriptions: () => [Permissions.onChange("camera", (response) => Message.ChangedCamera({ response }))]
```

A denial isn't a failure, it's `granted: false`; `PermissionFailed` means the request couldn't be made (another is open, the app doesn't declare the permission, or `location-background` before `location-foreground`). When `canAskAgain` is false, `Request` resolves without a prompt: send the person to Settings with `OpenSettings`. `onChange` reports the state when it starts and again when it has changed on returning to the foreground.

iOS prompts once per permission, so any denial makes `canAskAgain` false; Android allows a second prompt, and the module records "don't ask again" (a denial after a rationale, or a second denial) in SharedPreferences, since Android doesn't report it. `limited` is iOS's limited photo library or Android 14's selected photos, approximate location on both, and iOS's provisional notifications. On Android, `media-library` is `READ_MEDIA_IMAGES` + `READ_MEDIA_VIDEO` from 13 (plus `READ_MEDIA_VISUAL_USER_SELECTED` from 14) and `READ_EXTERNAL_STORAGE` before; `media-library-write-only` and, before Android 13, `notifications` have no runtime permission, so they report the state without a prompt. iOS shows the upgrade to background location once; Android 11 and later send the person to Settings for it. The usage strings are in `ios/NitroUI/Info.plist` and the permissions in `android/app/src/main/AndroidManifest.xml`. Audio-only media, iOS's full-accuracy and provisional-notification requests, and Expo's per-module permission hooks aren't ported. `src/demos/Permissions.ts` shows every kind's live state, checks and requests, a typed failure, and Settings.
## Haptics

Haptic feedback from the [`nitro-ui-haptics`](https://github.com/DewXIT/nitro-ui-haptics) package (0.1.1): `UIImpactFeedbackGenerator`, `UINotificationFeedbackGenerator` and `UISelectionFeedbackGenerator` on iOS, and on Android the window's `performHapticFeedback`, which needs no `VIBRATE` permission. `bun run nitro-ui prepare` links it and registers its Android activity initializer; there's no other setup. `src/effect-ui-nitro/Haptics.ts` wraps it as three `Command.Service`s that can't fail, `Impact`, `Notification` and `Selection`, which `NitroApp` provides, and exports `impact`, `notification` and `selection` as plain Effects for use elsewhere:

```ts
ClickedLike: ($) =>
  $.evolve({ liked: true }).run(Haptics.Impact.make({ style: "light" }).pipe(Command.asNoop))
```

`Impact` takes a `style` (`light`, `medium`, `heavy`, `soft` or `rigid`, default `medium`), and `Notification` a `type` (`success`, `warning` or `error`, default `success`); each passes straight to the package. A device without haptics does nothing: the iOS simulator, most Android emulators, an iPhone in Low Power Mode or with System Haptics off. A native error is logged, not failed, since a missed tap is never worth stopping a component. Android plays system feedback constants rather than tuned waveforms, so it has three strengths: `light` and `soft` are `KEYBOARD_TAP`, `medium` is `VIRTUAL_KEY`, `heavy` and `rigid` are `LONG_PRESS`; `success` and `error` are `CONFIRM` and `REJECT` from Android 11 (else `VIRTUAL_KEY` and `LONG_PRESS`), `warning` is `LONG_PRESS`, and `selection` is `CLOCK_TICK`. It follows the person's touch-feedback setting, so with that off Android plays nothing. `src/demos/Haptics.ts` sends each kind and says which it sent, so it can be checked on a simulator by reading the screen.

## Sensors

`Modules/Sensors` is an app-local Nitro module modelled on `expo-sensors`: CoreMotion on iOS (`CMMotionManager` for the accelerometer, gyroscope, magnetometer and device motion, `CMAltimeter` for the barometer), `SensorManager` on Android. `src/effect-ui-nitro/Sensors.ts` exposes each sensor as a Subscription, `onAccelerometer`, `onGyroscope`, `onMagnetometer`, `onBarometer` and `onDeviceMotion`, which runs the sensor while a component asks for it and stops it when the component stops asking. `IsAvailable`, `GetPermissions` and `RequestPermissions` are `Command.Service`s that `NitroApp` provides; `isAvailable(sensor)`, `getPermissions` and `requestPermissions` are the same as plain Effects.

```ts
subscriptions: ({ model }) => [
  model.isTilting && Sensors.onAccelerometer({
    intervalMs: 100,
    onReading: ({ x, y, z }) => Message.Tilted({ x, y, z }),
    onError: (error) => Message.FailedSensor({ reason: error._tag === "SensorUnavailable" ? "no accelerometer" : error.reason })
  })
]
```

When the device has no such sensor the Subscription sends `onError` with `SensorUnavailable` once and ends, so the iOS simulator, which has no motion sensors, says so rather than waiting. A sensor that can't start, an iOS barometer without the Motion & Fitness permission, or an interval that isn't a number fails with `SensorFailed`. Readings arrive at most once per `intervalMs` (100 by default, at least 10); a new interval is a new Subscription key, so the sensor restarts at it.

Units follow Expo: the accelerometer in g, the gyroscope in rad/s, the magnetometer in µT (calibrated), the barometer in hPa with the altitude change in metres since the Subscription started, and device motion's accelerations in m/s², `rotation` (attitude) in radians and `rotationRate` in degrees per second. Timestamps are seconds since boot. Unlike Expo, both platforms agree on signs and axes: Android's accelerometer, gravity and user acceleration are negated to match CoreMotion (lying face up, z ≈ -1 g), and `rotationRate` is `alpha` about z, `beta` about x and `gamma` about y on both. Only the iOS barometer needs a permission, Motion & Fitness, with `NSMotionUsageDescription` in Info.plist; Android needs none. The iOS barometer reports about once a second whatever the interval. Android delivers one reading per interval, the first at or after each due time, so a sensor that runs faster than asked is thinned to the interval rather than to a fraction of it. Android pauses sensors while the app is in the background; iOS stops delivering them anyway, so the demo's rate leaves out gaps long enough to be a pause. The pedometer, light sensor, uncalibrated magnetometer and Expo's `orientation` field aren't ported. `src/demos/Sensors.ts` starts and stops each sensor, shows its rate, the permission and a typed failure.
## Camera

nitro-ui has no camera, so `Modules/Camera` is an app-local native view (a Nitro view extending nitro-ui's `View`) modelled on Expo's `CameraView`: an `AVCaptureSession` with an `AVCaptureVideoPreviewLayer` and `AVCapturePhotoOutput` on iOS, CameraX (`PreviewView` and `ImageCapture`, declared in the module's `android/build.gradle`) on Android. `src/effect-ui-nitro/Camera.ts` exposes it as the `Camera.view(h)` element, with `facing`, `flash` and `zoom` props and `ready` and `mountError` events, and the `TakePicture` Command, which fails with `TakePictureFailed`. `NitroApp` provides `Camera.layer`. The camera never asks for permission: request `camera` with `Permissions.Request` first.

```ts
view: (h, model) =>
  Camera.view(h)
    .layout({ height: 360 })
    .facing(model.facing)
    .flash(model.flash)
    .on("ready", Message.CameraReady())
    .on("mountError", ({ code, message }) => Message.CameraFailed({ code, message })),

ClickedTakePicture: ($) =>
  $.run(Camera.TakePicture.make({ quality: 0.8 }).pipe(Command.match({
    onSuccess: ({ uri, width, height }) => Message.TookPicture({ uri, width, height }),
    onFailure: ({ reason }) => Message.PictureFailed({ reason })
  })))
```

The camera runs while the view is on screen and stops when its screen is covered or closed. `ready` fires each time the preview starts showing frames: on mount, after switching `facing`, and on coming back. `mountError`'s `code` is `unavailable` (no camera facing that way; the iOS simulator has none), `permission` (not granted when the view started; a view that started without permission stays stopped, so remount it, for example with a `key`, once it's granted), `configuration` (the system refused the camera or it failed while running), or `timeout` (Android: the camera opened but sent no frames within 10 seconds; it stays open, so `ready` still follows if frames come late). On Android the view uses the lowest-numbered camera for its facing, its primary one. An emulator whose back camera is the host's webcam (`hw.camera.back=webcam0` in its `config.ini`) sends no frames when the emulator can't read the webcam, so the back camera ends in `timeout` there; set the AVD's back camera to `emulated` (or let the emulator use the Mac's camera) to see frames. `TakePicture` takes the camera with `.id(...)` (default `"default"`) and a JPEG `quality` from 0 to 1, and writes the picture to the cache directory, returning its `file://` URI and upright size in pixels. `zoom` runs from 0 to 1: `setLinearZoom` on Android, the wide camera's zoom factor up to 10x on iOS. The iOS file keeps the sensor's pixels with an EXIF orientation (viewers turn it upright); Android rotates the pixels. On Android `TakePicture` fails with `TakePictureFailed` when the preview isn't showing frames yet, or when a capture doesn't finish within 15 seconds. Neither mirrors front-camera pictures. Barcode scanning, video recording, the torch, `animateShutter`, `pictureSize`, base64 and EXIF output, and Expo's `PictureRef` aren't ported. `src/demos/Camera.ts` shows permission, the preview with flip, flash and zoom, a picture, the simulator's `unavailable` error, and a typed failure.
## Image picker

Picking photos and videos after `expo-image-picker`, in the app-local `Modules/ImagePicker`. The library picker is `PHPickerViewController` on iOS and the photo picker (`ActivityResultContracts.PickVisualMedia`, which falls back to the document picker on devices without one) on Android; neither needs a permission. The camera is `UIImagePickerController` on iOS and the camera app through `ActivityResultContracts.TakePicture` on Android, writing to a `FileProvider` the app's manifest declares. `src/effect-ui-nitro/ImagePicker.ts` wraps them as two `Command.Service`s, `LaunchImageLibrary` and `LaunchCamera`, which `NitroApp` provides, and exports `launchImageLibrary` and `launchCamera` as plain Effects:

```ts
ClickedPick: ($) =>
  $.run(ImagePicker.LaunchImageLibrary.make({ mediaTypes: "all", allowsMultipleSelection: true, selectionLimit: 3 }).pipe(
    Command.match({
      onSuccess: ({ canceled, assets }) => Message.Picked({ canceled, assets }),
      onFailure: ({ reason }) => Message.Failed({ reason })
    })
  ))
```

Each asset is copied into the app's cache directory and has a `file://` `uri`, `width` and `height` (upright, with EXIF or video rotation applied), `type` (`image` or `video`), `fileName`, `fileSize`, `mimeType` and, for a video, `duration` in milliseconds. Cancelling succeeds with `canceled: true` and no assets. `LaunchCamera` asks for the camera permission through `Permissions` first and fails with `CameraPermissionDenied` (carrying the `PermissionResponse`) when it's refused; bad options, a picker already open or no camera fail with `ImagePickerFailed`. `h.image` shows a picked image from its `uri`: file URIs go through nitro-ui's `ImageFactory.loadFromFileAsync`, decoded at full size.

`quality` below 1 re-encodes images as JPEG; at 1 (the default) the original file is copied, so an iPhone photo stays HEIC. Videos are always copied unchanged. Left out from Expo: editing and cropping, live photos, base64 and EXIF output, recording video with the camera, and the legacy Android picker option. The iOS simulator has no camera, so `Take a photo` fails there with "This device has no camera."; the Android emulator's virtual camera works. On Android the photo picker caps multiple selection at the system's limit. `fileName` is the original name (`IMG_0005.JPG`), as Expo reports it, when the app can read the library: on iOS from the asset's Photos resource, on Android from MediaStore, since the photo picker itself names files by their MediaStore id (`22.jpg`). Without that access it falls back to the picker's suggested name plus the file's extension on iOS and the picker's name on Android. A re-encoded image's `fileName` ends in `.jpg`; the cached copy's own name is a UUID. `src/demos/ImagePicker.ts` covers each picker, cancel, the denied camera and a typed failure, showing results as text.
## Media library

The photo library after `expo-media-library`, in the app-local `Modules/MediaLibrary`: the Photos framework on iOS (`PHAssetChangeRequest`, `PHFetchResult`, `PHImageManager`), MediaStore on Android. `src/effect-ui-nitro/MediaLibrary.ts` wraps it as Commands, `SaveToLibrary`, `CreateAsset`, `GetAssets`, `GetAssetInfo`, `GetAlbums`, `CreateAlbum`, `AddAssetsToAlbum`, plus `GetPermissions` / `RequestPermissions` (the Permissions module's `media-library` kinds), which `NitroApp` provides, and exports each as a plain Effect too. They fail with `MediaLibraryPermissionDenied`, `MediaLibraryNotFound` or `MediaLibraryFailed`. An asset's `uri` is `ph://...` on iOS and `content://...` on Android, which an image view can't load, so `MediaLibrary.thumbnail(asset, size)` returns an `ImageLoader` for `h.image`, and `GetAssetInfo` gives a `file:///` `localUri`, a plain file URL with no fragment or query, on both platforms:

```ts
ClickedList: ($) =>
  $.run(MediaLibrary.GetAssets.make({ first: 20, mediaType: "photo" }).pipe(Command.match({
    onSuccess: (page) => Message.GotPage({ page }), // { assets, endCursor, hasNextPage, totalCount }
    onFailure: (error) => Message.Failed({ tag: error._tag, message: error.message })
  }))),

view: (h, { page }) => page.assets.map((asset) =>
  h.image.key(asset.id).source(MediaLibrary.thumbnail(asset, { width: 200, height: 200 })).layout({ width: 64, height: 64 }))
```

Assets come newest first, paged by an offset cursor (pass `endCursor` as `after`); iOS sorts by creation date, Android by date added. Nothing prompts by itself: request access first, or a call fails with `MediaLibraryPermissionDenied`. `SaveToLibrary` needs only write access (iOS's add-only access; nothing on Android 10 and later), so it doesn't return the asset; `CreateAsset` does, and needs full or limited access on iOS. With iOS's limited access or Android 14's selected photos, listing returns only the chosen items plus what the app saved. Albums differ most: on iOS they're the person's own albums and adding an asset adds a reference; on Android an album is a folder of media (a MediaStore bucket), so `CreateAlbum` needs a first asset and fails without one, and adding an asset copies its file into the folder (moving another app's file would need a consent dialog). Deleting assets, moving between albums, smart albums, location/EXIF, change listeners, sort options and audio aren't ported. `src/demos/MediaLibrary.ts` saves a bundled sample photo or video (an empty simulator works), lists with thumbnails, pages, makes an album, and shows typed failures.

## Audio

Audio is Software Mansion's [`nitro-audio-api`](https://www.npmjs.com/package/nitro-audio-api), the NitroUI port of `react-native-audio-api`'s Web Audio engine (`AudioContext`, nodes, `decodeAudioData`, `AudioRecorder`, `AudioManager`). It replaced the app-local `Modules/Audio` (AVPlayer and ExoPlayer, modelled on `expo-audio`). `src/effect-ui-nitro/Audio.ts` keeps that module's Commands and Subscriptions on top of it. `NitroApp` provides `Audio.layer`. Players are addressed by an id the app picks, so several play at once:

```ts
ClickedLoad: ($) =>
  $.run(Audio.Load.make({ id: "song", uri: "https://example.com/song.mp3" }).pipe(Command.match({
    onSuccess: (status) => Message.Loaded({ duration: status.duration }),
    onFailure: ({ reason }) => Message.LoadFailed({ reason })
  }))),
ClickedPlay: ($) =>
  $.run(Audio.Play.make({ id: "song" }).pipe(Command.match({
    onSuccess: () => Message.Played(),
    onFailure: ({ reason }) => Message.PlayFailed({ reason })
  }))),

subscriptions: () => [
  Audio.onPlayerStatus("song", (status) => Message.GotStatus({ status })),
  Audio.releaseOnStop(["song"])
]
```

`Load` takes an `https://`, `http://` or `file://` URI, downloads the whole file and decodes it into an `AudioBuffer` on one shared `AudioContext`, and succeeds once it's decoded, failing with `PlayerFailed` when it can't be (a 404, an unknown scheme, a missing file). Decoding to PCM takes a moment for long files, and their samples' memory. Each `Play` starts a fresh `AudioBufferSourceNode` (pitch corrected) at the current position into the player's own `GainNode`; `Pause`, `SeekTo`, `SetVolume` (0 to 1, the gain), `SetLoop`, `SetPlaybackRate` (0.5 to 2) and `Release` control it, and the position is tracked on the context's clock. Each fails with `PlayerFailed` for an id that isn't loaded. `onPlayerStatus` sends `PlayerStatus` (`isLoaded`, `playing`, `isBuffering` while decoding, `currentTime`, `duration`, `volume`, `loop`, `playbackRate`, `didJustFinish`, `error`, times in seconds) at each change and every `updateIntervalMs` (default 500) while playing. Players outlive the component that loaded them, so `releaseOnStop` frees them when it goes. `PlayTone` plays an oscillator (`sine`, `square`, `sawtooth`, `triangle`) through a gain envelope, a small taste of the Web Audio graph.

`SetAudioMode` sets `playsInSilentMode`, `interruptionMode` (`mixWithOthers`, `duckOthers`, `doNotMix`) and `allowsRecording`, mapped onto `AudioManager.setSystemOptions`' iOS session (`playback`, `ambient` when silent mode mutes, `playAndRecord` with `defaultToSpeaker` while recording is allowed; the interruption mode is the category option). Android has no equivalent options there, so the mode only gates recording on Android. `GetMicrophonePermission` and `RequestMicrophonePermission` go through `AudioManager` and return the shared `PermissionResponse`.

Recording: `StartRecording` (`quality` `high` or `low`, optional metering) needs the microphone permission and fails with `MicrophoneNotGranted` without it, or `RecordingFailed` when the mode doesn't allow recording or one is running. It records with an `AudioRecorder` to a mono `.m4a` in the cache directory. `PauseRecording`, `ResumeRecording` and `StopRecording` follow; `StopRecording` succeeds with the file's `file://` URI and its length, ready for `Load`. `onRecorderStatus` sends `isRecording`, `isPaused`, `durationMillis`, `metering` (the RMS level of the recorder's PCM buffers, in dBFS) and `url`. Each action is also a plain Effect (`Audio.load`, `Audio.startRecording`...).

nitro-audio-api's build options (`enableFFmpeg` and others in `package.json`) are left at their defaults. Background playback, lock-screen and recording notifications (and so Android's foreground service), streaming playback, input selection and interruption events aren't wired into the wrapper, though nitro-audio-api supports them. `src/demos/Audio.ts` plays an HTTPS sample, records a clip and plays it back, changes the mode, plays tones, and shows the permission-denied and typed failures.

## Video

nitro-ui has no video, so `Modules/Video` is an app-local native view modelled on Expo's `VideoView` and `VideoPlayer`, with the player owned by the view: `AVPlayer` shown by an `AVPlayerViewController`'s view on iOS, Media3 ExoPlayer (with HLS) in its `PlayerView` on Android, declared in the module's `android/build.gradle`. `src/effect-ui-nitro/Video.ts` exposes it as the `Video.view(h)` element. The model says what should happen through its props (`source`, `playing`, `muted`, `loop`, `nativeControls`, `contentFit`, `timeUpdateInterval`) and the events report back: `statusChange` (`idle`, `loading`, `readyToPlay`, or `error` with a message), `playingChange`, `timeUpdate` (`currentTime`, `duration`, `bufferedPosition`) and `playToEnd`. Seeking is the `Seek` Command, which fails with `SeekFailed`; `NitroApp` provides `Video.layer`.

```ts
view: (h, model) =>
  Video.view(h)
    .layout({ width: "100%", aspectRatio: 16 / 9 }) // aspectRatio needs a width
    .source("https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_ts/master.m3u8")
    .playing(model.playing)
    .muted(model.muted)
    .on("playingChange", ({ isPlaying }) => Message.PlayingChanged({ isPlaying }))
    .on("timeUpdate", ({ currentTime, duration }) => Message.TimeUpdated({ currentTime, duration })),

ClickedSkip: ($) =>
  $.run(Video.Seek.make({ to: $.model.currentTime + 10 }).pipe(Command.match({
    onSuccess: ({ currentTime }) => Message.Seeked({ currentTime }),
    onFailure: ({ reason }) => Message.SeekFailed({ reason })
  })))
```

Seeking is a Command rather than a `currentTime` prop because it's something that happens once, not state: the time moves by itself while playing, and setting a prop to the value it already has wouldn't seek again. `Seek` takes the video with `.id(...)` (default `"default"`) and fails when none is on screen, before the source has loaded, or when another seek replaces it. The native controls, the end of the video, an error, audio focus loss on Android and leaving the screen can all stop playback, so keep the model's `playing` in step with `playingChange`; playing again after the end starts over. The player exists while the view is in a window: it's released when the view unmounts or its screen is covered, and opens the source again at the same time when it comes back (the status goes `idle`, then `loading`). `timeUpdate` fires at the interval (default 1 second) while playing, once the source has loaded (so the duration is known while paused), after each seek, and where playback stops; with no `timeUpdate` handler native doesn't tick. iOS seeks exactly and resolves when the frame is reached; ExoPlayer seeks to the nearest frame and resolves at once. Playing unmuted sets the iOS audio session to `.playback`, so sound plays with the ringer off; Android takes audio focus unless muted. On Android the video draws on a `TextureView` rather than Media3's default `SurfaceView`, so it clips to `cornerRadius` as on iOS, without `overflow: hidden`. Picture-in-picture, fullscreen, DRM, subtitles and audio tracks, volume and playback rate, thumbnails, preloading, lock-screen controls and Expo's shared `VideoPlayer` object aren't ported; iOS's controls still show their fullscreen button. `src/demos/Video.ts` shows an MP4, an HLS stream, a broken URL's error, every prop, seeking and a typed failure.

## Location

nitro-ui has no location API, so `Modules/Location` is an app-local Nitro module modelled on `expo-location`'s foreground API: Core Location on iOS (a `CLLocationManager` per request or watcher, `CLGeocoder` for addresses), and on Android the framework `LocationManager` through `LocationManagerCompat` (`androidx.core`, declared in the module's `android/build.gradle`) and `Geocoder`, so the app needs no Google Play Services. Expo uses Play Services' fused provider there; Android 12 and later have a fused provider of their own, which the module prefers, and before that it picks GPS for `high` accuracy and above and the network provider below. `src/effect-ui-nitro/Location.ts` wraps it as the `GetCurrentPosition`, `GetLastKnownPosition`, `HasServicesEnabled` and `ReverseGeocode` Commands and the `onPosition` and `onHeading` Subscriptions, which `NitroApp` provides with `Location.layer`. The foreground permission goes through the Permissions module: `GetForegroundPermissions` and `RequestForegroundPermissions` are `Permissions.get` / `Permissions.request` of `"location-foreground"`. Each is also a plain Effect (`getCurrentPosition(options)`, `getLastKnownPosition(options)`, `hasServicesEnabled`, `reverseGeocode(coordinate)`).

```ts
ClickedLocate: ($) =>
  $.run(Location.GetCurrentPosition.make({ accuracy: "high", timeoutMs: 10_000 }).pipe(Command.match({
    onSuccess: ({ coords }) => Message.Located({ latitude: coords.latitude, longitude: coords.longitude }),
    onFailure: (error) => Message.LocateFailed({ reason: error._tag === "LocationPermissionDenied" ? "Allow location first" : error.reason })
  }))),

subscriptions: ({ model }) => [
  model.isTracking && Location.onPosition({
    accuracy: "high",
    timeIntervalMs: 1000,
    distanceInterval: 10,
    onPosition: ({ coords }) => Message.Moved({ latitude: coords.latitude, longitude: coords.longitude }),
    onError: (error) => Message.TrackingFailed({ reason: error.reason })
  })
]
```

`Accuracy` is Expo's six levels as strings, `lowest` to `best-for-navigation`, mapped as Expo maps them (`kCLLocationAccuracy…` on iOS, a request quality on Android). A fix is Expo's `LocationObject`, `{ coords, timestamp, mocked }`, with fields the fix doesn't have (altitude, speed, course) left out rather than `null` or `-1`. Failures are typed: `LocationPermissionDenied` (not granted, or revoked while watching), `LocationServicesDisabled` (off for the device, or turned off while watching), `LocationTimeout`, `LocationUnavailable` (no fix, or no compass or geocoder) and `LocationFailed` (bad arguments, the geocoder unreachable). `GetLastKnownPosition` succeeds with `null` when the system has no fix that fits `maxAgeMs` and `requiredAccuracy`. `onPosition` sends `onError` once and ends; a new accuracy or interval is a new Subscription key, so watching restarts with it. `onHeading` needs no permission, but `trueHeading` is left out until the device has a location.

Core Location has no time interval, so iOS drops fixes that come sooner than `timeIntervalMs` itself, as Android does; it has no timeout either, so the module races `requestLocation` against one. Without `timeoutMs`, Android gives up after about 30 seconds with `LocationUnavailable` and iOS waits for Core Location's own error. Android's heading comes from the accelerometer and magnetometer, as Expo computes it, with the declination from the last known fix; iOS's from `CLHeading`. Android's `Geocoder` has no time zone, so `timezone` is iOS only. The usage string is `NSLocationWhenInUseUsageDescription` in `ios/NitroUI/Info.plist`, and `ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION` are in the manifest. Background location, geofencing, forward geocoding, `enableNetworkProviderAsync`, `getProviderStatusAsync` and Expo's `mayShowUserSettingsDialog` aren't ported. `src/demos/Location.ts` covers the permission, services, each Command at a chosen accuracy, watching, heading, geocoding and three typed failures. Set the simulator's location with `xcrun simctl location booted set 37.3349,-122.009` and the emulator's with `adb emu geo fix -122.009 37.3349` (longitude first).
## Notifications

Local notifications after `expo-notifications`, in the app-local `Modules/Notifications`: `UNUserNotificationCenter` on iOS; on Android, `NotificationManager` posts and `AlarmManager` schedules, with each request kept in SharedPreferences so it can be listed and re-armed after a reboot, an app update or a force stop. `src/effect-ui-nitro/Notifications.ts` wraps it as Commands, `Schedule`, `Cancel`, `CancelAll`, `GetScheduled`, `DismissAll`, `SetForegroundPresentation`, `GetLastResponse`, `GetBadgeCount` / `SetBadgeCount`, `SetChannel` / `DeleteChannel` / `GetChannels`, which `NitroApp` provides, and as plain Effects. They fail with `NotificationFailed`. Delivered and tapped notifications are Subscriptions, `onReceived` and `onResponse`. The permission is the Permissions module's `notifications` kind (`Notifications.requestPermissions` is that):

```ts
ClickedRemind: ($) =>
  $.run(Notifications.Schedule.make({
    content: { title: "Stand up", body: "Time to stretch.", data: { screen: "timer" }, sound: true },
    trigger: { type: "seconds", seconds: 60 } // or { type: "date", date }, { type: "daily", hour, minute }, none for now
  }).pipe(Command.match({
    onSuccess: (identifier) => Message.Scheduled({ identifier }),
    onFailure: ({ reason }) => Message.Failed({ reason })
  }))),

subscriptions: () => [Notifications.onResponse((response) => Message.Tapped({ data: response.notification.content.data }))]
```

In the foreground both platforms keep a notification quiet until `SetForegroundPresentation` says to show it (iOS's `willPresent`; Android doesn't post it). `onReceived` hears it while the app is open on iOS, and whenever the process is alive on Android. A tap that launches the app comes before any subscriber, so read it with `GetLastResponse`. On iOS that needs the module's delegate installed before launch ends, which its app delegate subscriber `NotificationsAppDelegateSubscriber` does in `didFinishLaunching` (see [Module lifecycle hooks](#module-lifecycle-hooks)); without it, everything but that launch tap still works. Android needs no Activity code: a tap opens the app's Activity with its own action, read from the launch intent and from `onNewIntent`; `AndroidManifest.xml` declares the alarm/boot receiver, `RECEIVE_BOOT_COMPLETED` and `SCHEDULE_EXACT_ALARM` (Android 14 doesn't grant that by default, and alarms may then come a little late). The badge count is iOS only and fails on Android, which has none; a notification's `badge` is the number launchers that show one use. Channels are Android only and do nothing on iOS, as in Expo; posts go to a `default` channel of high importance unless they name one, and a missing one fails. Android uses the app icon as the small icon. Remote push isn't here: it needs an APNs key or certificate and the Push Notifications entitlement on iOS, a Firebase project with `google-services.json` and `firebase-messaging` on Android, then token Commands and the remote-notification delegate methods. Categories and action buttons, attachments, time-sensitive interruption levels, weekly/yearly and repeating-interval triggers aren't ported. `src/demos/Notifications.ts` schedules each trigger, lists and cancels, toggles foreground display, shows taps, and fails on a past date (and, on Android, on the badge and a missing channel).

## Liquid Glass

`nitro-ui-glass` is an optional nitro-ui package, not part of core. It draws Apple's Liquid Glass material on iOS 26 and later. It's already in `app.json`'s `modules`, so its native views are in both apps. Its own `LiquidGlassView` is a React wrapper, so `src/effect-ui-nitro/Glass.ts` wraps the same native views as Effect UI elements:

```ts
Glass.view(h)
  .effect("regular")          // or "clear"; "none" removes the material
  .interactive(true)          // grows and shimmers when touched
  .tintColor(Color.dynamic(0x0a84ff66, 0x409cff66))
  .style({ cornerRadius: 28 })
  .layout({ padding: 20 })
  .children(h.text.children("On glass"))

// Glass views closer than `spacing` merge into one shape.
Glass.container(h).spacing(24).layout({ flexDirection: "row", gap: 6 }).children(a, b, c)
```

On Android and on iOS before 26 the glass views are plain views. Check `Glass.isSupported` and give them a fallback background. The "Liquid Glass" demo shows a glass card and three shapes that merge and spread over a photo.

## Biometrics

Biometric authentication after `expo-local-authentication`, in the app-local `Modules/Biometrics`: `LocalAuthentication`'s `LAContext` on iOS (Face ID, Touch ID, Optic ID), androidx `BiometricPrompt` and `BiometricManager` on Android. `src/effect-ui-nitro/Biometrics.ts` wraps it as Commands, `Authenticate`, `CancelAuthenticate`, `HasHardware`, `IsEnrolled`, `SupportedAuthenticationTypes` and `GetEnrolledLevel`, which `NitroApp` provides, and as plain Effects (`authenticate`, `getEnrolledLevel`, ...). `Authenticate` fails with a tagged error: `UserCancel`, `SystemCancel`, `AppCancel`, `UserFallback`, `NotEnrolled`, `NotAvailable`, `Lockout`, `PasscodeNotSet`, `AuthenticationFailed`, `Timeout`, or `Failed { reason }` for the rest:

```ts
ClickedSignIn: ($) =>
  $.run(Biometrics.Authenticate.make({ promptMessage: "Sign in", disableDeviceFallback: true }).pipe(Command.match({
    onSuccess: () => Message.SignedIn(),
    onFailure: (error) => error._tag === "UserFallback" ? Message.ShowPasswordForm() : Message.Failed({ error: error._tag })
  })))
```

By default the device passcode is the fallback after failed attempts (`.deviceOwnerAuthentication`, `BIOMETRIC_WEAK | DEVICE_CREDENTIAL`); `disableDeviceFallback` allows biometrics only. `fallbackLabel` is iOS's fallback button, which then fails with `UserFallback`; `biometricsSecurityLevel` (`weak` or `strong`, Class 2 or 3) and `requireConfirmation` are Android only. One prompt opens at a time; a second fails with `AppCancel`. `CancelAuthenticate`, or interrupting `authenticate`, closes the prompt with `AppCancel` on both platforms: iOS invalidates the `LAContext`, which Expo doesn't do. A face or finger that doesn't match fails with `AuthenticationFailed` on iOS; Android's prompt lets the person retry until `Lockout`. iOS biometrics are all `biometricStrong`. iOS needs `NSFaceIDUsageDescription` in `ios/NitroUI/Info.plist` (without it a Face ID prompt fails with `NotAvailable` instead of crashing), and Android `USE_BIOMETRIC` in the manifest. Not ported: Android's prompt subtitle and description, and crypto-bound authentication (`SecureStore`'s `requireAuthentication`, through `nitro-keychain`, does that). `src/demos/Biometrics.ts` checks the device, authenticates with and without the passcode fallback, cancels from the app, and shows the typed failures.
## Keep awake

nitro-ui has no keep-awake API, so `Modules/KeepAwake` is an app-local Nitro module modelled on `expo-keep-awake`: `UIApplication.isIdleTimerDisabled` on iOS, `FLAG_KEEP_SCREEN_ON` on the Activity's window on Android. As in Expo, several tags can be active at once and the screen stays awake while any is. `src/effect-ui-nitro/KeepAwake.ts` has the Subscription form, Effect UI's `useKeepAwake`: return `KeepAwake.subscription(tag)` from `subscriptions` and the tag is held for exactly as long as it's returned:

```ts
subscriptions: ($) => [$.model.playing && KeepAwake.subscription("player")]
```

For a tag a component turns on and off itself there are the `Activate` and `Deactivate` Commands (and `GetState`), failing with `KeepAwakeFailed`, provided by `NitroApp` as `KeepAwake.layer`; `KeepAwake.onChange` sends the active tags and the platform's flag, read back, on each change. The same actions are plain Effects (`KeepAwake.activate(tag)`, `deactivate`, `getState`). Deactivating a tag that isn't active fails, where Expo ignores it, so a mistyped tag shows up. Tags are per process and shared, so a `Deactivate` of a Subscription's tag releases it under the Subscription: give each place its own tag. A Command's tag outlives the component that activated it until something deactivates it. Android sets the flag again when the Activity is recreated, and fails to activate when there's no Activity; iOS disables the idle timer again each time the app becomes active, in case something else re-enabled it. A JS reload releases every tag. `src/demos/KeepAwake.ts` toggles two tags, holds a third with the Subscription, reads the state back, and fails on an inactive and an empty tag.

## Screen orientation

nitro-ui has no orientation API, so `Modules/ScreenOrientation` is an app-local Nitro module modelled on `expo-screen-orientation`, with Expo's `Orientation` and `OrientationLock` values as string literals (`"portraitUp"`, `"landscape"`, `"default"`, …). `src/effect-ui-nitro/ScreenOrientation.ts` has the `Lock`, `Unlock`, `GetState` and `SupportsLock` Commands, provided by `NitroApp` as `ScreenOrientation.layer`, and `onChange`, Expo's `addOrientationChangeListener`, which sends the orientation and the lock on start and on each change:

```ts
subscriptions: () => [ScreenOrientation.onChange((state) => Message.ChangedOrientation({ state }))]
// in update
$.run(ScreenOrientation.Lock.make({ lock: "landscape" }).pipe(Command.match({ onSuccess, onFailure })))
```

A lock fails with `InvalidLock` for `"other"` and `"unknown"` (they only read back), `UnsupportedLock` when the device or the app's settings can't honour it, and `ScreenOrientationFailed` otherwise. The same actions are plain Effects (`lock`, `unlock`, `getState`, `supportsLock`). The window size isn't duplicated here: `NitroEnvironment.onWindowSize` already follows a rotation.

On iOS, nitro-ui owns the view controllers, so the lock is the mask the app's delegates return: the module's scene delegate subscriber answers `supportedInterfaceOrientations(for:)` (iOS 27, where the app delegate's method is deprecated) and its app delegate subscriber `application(_:supportedInterfaceOrientationsFor:)` (earlier), both with the lock, and with nothing when unlocked (see [Module lifecycle hooks](#module-lifecycle-hooks)). The module's package.json adds `UISupportedInterfaceOrientations~iphone` and `~ipad` to the Info.plist with UIKit's defaults, so the set a lock is narrowed to is written down. A lock then calls `setNeedsUpdateOfSupportedInterfaceOrientations()` and `UIWindowScene.requestGeometryUpdate`, which turns the screen when the current orientation isn't allowed, and fails with a clear error when neither hook is there. A lock is narrowed to the Info.plist's supported orientations: the iPhone list here has no upside down, so `portrait` means portrait up and `portraitDown` is unsupported. An iPad app that can multitask (no `UIRequiresFullScreen`) has its locks ignored by iPadOS, so there only `default` and `all` are supported. The orientation is `effectiveGeometry.interfaceOrientation`, watched with KVO and `UIDevice.orientationDidChangeNotification`.

On Android a lock is `Activity.requestedOrientation` (Expo's mapping: `landscapeRight` is `SCREEN_ORIENTATION_LANDSCAPE`) and the orientation is the display's rotation, read on every change through a `DisplayListener`. The manifest doesn't declare `configChanges`, so a rotation recreates `MainActivity`; `NitroActivity` keeps the JS runtime in a retained ViewModel, so Effect UI state survives, and the module sets its lock again on the new Activity. Android 16 ignores orientation locks on screens 600dp and wider for apps targeting it, so there only `default` and `all` are supported. On both platforms the lock is per process, outlives the screen that set it, and is lifted by a JS reload. `src/demos/ScreenOrientation.ts` shows the live orientation, lock and window size, locks and unlocks, lists the supported locks, and fails on `portraitDown` (iPhone) and `"other"`.
## Splash screen

nitro-ui 0.3.0 can already hold the launch screen (`Window.showSplashScreen` / `hideSplashScreen`): on iOS it overlays the launch storyboard on its window, the way `expo-splash-screen` does, and on Android `NitroActivity` keeps the system splash with AndroidX SplashScreen's keep-on-screen condition. It has no fade, so `Modules/SplashScreen` adds one, modelled on Expo's `setOptions({ fade, duration })`: on iOS a snapshot of the splash covers the window and fades out, on Android 12+ the module takes over the system splash's exit animation (an Activity initializer sets the listener in `onCreate`, which Android requires). `src/effect-ui-nitro/SplashScreen.ts` is the Effect UI side. An app that does nothing keeps the old behaviour, the splash goes at first render. To keep it until the first screen is ready, opt in on the runner, as Expo's `preventAutoHideAsync`, and return the `Hide` Command from `update` once the Model says so:

```ts
NitroApp.register(App, {}, { splashScreen: { preventAutoHide: true, timeout: "10 seconds" } })

SucceededLoadFeed: ($, { feed }) =>
  $.evolve({ feed }).run(SplashScreen.Hide.make({ fade: true }).pipe(Command.match({
    onSuccess: () => AppMessage.CompletedHideSplash(),
    onFailure: ({ reason }) => AppMessage.FailedHideSplash({ reason })
  })))
```

`Hide` takes `fade` and `duration` (milliseconds, 400 by default) and succeeds with `{ hidden, faded }`; hiding when nothing is held succeeds with `hidden: false`, and a duration that isn't 0 or more fails with `SplashScreenFailed`. The safety timeout (10 seconds by default) hides a splash nobody hid, without a fade. `GetLaunch` reports what happened on this launch: not held, held and hidden by `Hide` or by the timeout, for how long, faded or not. The same actions are plain Effects (`SplashScreen.hide(options)`, `launchReport`). The opt-in is a runner option rather than a Command from `init` because the splash has to be held before the first render. iOS needs a launch storyboard (`ios/NitroUI/LaunchScreen.storyboard`, named by `UILaunchStoryboardName` in Info.plist, in place of the empty `UILaunchScreen`); without one the hold fails and `GetLaunch` says why. Android draws the splash from the launch theme (here the launcher icon on the window background; set `windowSplashScreenBackground` and friends in a `Theme.SplashScreen` theme to brand it) and can't fade before Android 12, where `Hide` succeeds with `faded: false`. With the exit listener in place, a hide without a fade cuts straight to the app on Android 12+, rather than the system's own short exit animation. In Debug builds the splash shows after the dev loader on iOS, and a JS reload shows it again on iOS but not on Android, which only holds it before its first draw. `src/demos/SplashScreen.ts` saves how long the next launch holds the splash, and with or without a fade; the root (`Demos`) reads it at launch, and the demo shows what happened.

## Tracking transparency

nitro-ui has no tracking API, so `Modules/TrackingTransparency` is an app-local Nitro module modelled on `expo-tracking-transparency`: `ATTrackingManager` and the IDFA (`ASIdentifierManager`) on iOS, the Google advertising ID (`AdvertisingIdClient`, from `play-services-ads-identifier`) on Android. `src/effect-ui-nitro/TrackingTransparency.ts` wraps it as Commands that return the shared `PermissionResponse`:

```ts
ClickedAllowTracking: ($) =>
  $.run(TrackingTransparency.RequestPermissions.make().pipe(Command.match({
    onSuccess: ({ granted }) => Message.AnsweredTracking({ granted }),
    onFailure: ({ reason }) => Message.FailedTracking({ reason })
  })))
```

`GetPermissions` reads the state, `RequestPermissions` asks, and `GetAdvertisingId` succeeds with the ID or `null` when there's none to give. The same actions are plain Effects (`getTrackingPermissions`, `requestTrackingPermissions`, `getAdvertisingId`, `isAvailable`), so an analytics service can check before it tracks. On iOS the prompt shows once, while the state is undetermined, and waits for the app to be active, as iOS only prompts then; `restricted` (parental controls, or "Allow Apps to Request to Track" off) is `denied` with `canAskAgain: false`, and the IDFA is all zeros, so `null`, until tracking is granted. `NSUserTrackingUsageDescription` is in `ios/NitroUI/Info.plist`; without it the request fails rather than crash the app. Android has no prompt: as in Expo, tracking is `granted`, but here an ad-personalization opt-out (or a deleted advertising ID on Android 12+) reads as `denied` with `canAskAgain: false`. The manifest declares `com.google.android.gms.permission.AD_ID`, without which Android 13+ hands out zeros. On a device without Google Play services, tracking reads as `granted` and `GetAdvertisingId` fails with `TrackingFailed`. `src/demos/TrackingTransparency.ts` shows the status, the request (allowed and denied), the advertising ID and a second request failing while one is open.

## Status bar

nitro-ui has no status bar API, so `Modules/StatusBar` is an app-local Nitro module modelled on `expo-status-bar`: view-controller-based `preferredStatusBarStyle`/`prefersStatusBarHidden` on iOS, `WindowInsetsControllerCompat` (`isAppearanceLightStatusBars`, hiding `statusBars()`) on Android. `src/effect-ui-nitro/StatusBar.ts` makes it part of the view, as Expo's `<StatusBar />` component: a screen mounts a `StatusBar(h)` element built from its Model, and the status bar follows it while it's mounted:

```ts
view: (h, model) =>
  h.view.children(
    StatusBar.StatusBar(h).style("light").hidden(model.fullScreen).animation("fade"),
    ...
  )
```

`style` is `auto` (the default: dark content in light mode, light content in dark mode, following the host's color scheme live), `light` or `dark`; `animation` (`none`, the default, `fade` or `slide`) is how it shows and hides. Several elements can be mounted at once: each field comes from the most recently mounted element that sets it, so a pushed screen's element wins and the one below is restored when it pops; with none mounted, the platform's default returns. Tabs keep every tab mounted, so there the last-mounted tab's element wins whichever tab shows. `SetStyle` and `SetHidden` are Commands (and `setStyle`/`setHidden` plain Effects) for the imperative case, as Expo's `setStatusBarStyle`/`setStatusBarHidden`: they apply at once, then sit under the elements from the next element change on, as React Native's do. `NitroApp` provides `StatusBar.layer`.

The appearance is app-wide: the app has one window. On iOS, `UIViewControllerBasedStatusBarAppearance` is YES in `ios/NitroUI/Info.plist`; the iOS 27 SDK turns the old app-level `UIApplication.setStatusBarStyle` into a no-op. UIKit asks the window's root controller, or a full-screen modal, for the style; those are nitro-ui's, so the module hooks the status bar getters of `UIViewController` and the UIKit containers to answer the app's appearance while one is set, and UIKit's own otherwise. A page sheet doesn't take over the status bar: at half height the app's appearance shows, and at full height UIKit shows light content over the dimmed screen behind. On Android, NitroActivity is edge-to-edge (`enableEdgeToEdge()`), so the bar is always transparent and the style is only the icons' color; hiding it removes its inset, which the safe area follows, and a swipe from the top shows it for a moment. A sheet is a dialog with its own window, which gets the same appearance; a Material sheet dragged under the status bar may pick the icon color for its own background. Android always uses its own show/hide animation. A dark mode change or rotation recreates the Activity, and the appearance is applied again to the new one. `src/demos/StatusBar.ts` switches the style, hides and shows with each animation, mounts a second element over the screen's, and runs both Commands; going back to the demo list restores its default.

## Mail composer

nitro-ui has no mail API, so `Modules/MailComposer` is an app-local Nitro module modelled on `expo-mail-composer`: `MFMailComposeViewController` on iOS, presented over the frontmost screen (a sheet included), and a mail app on Android, opened with `ACTION_SENDTO` and a `mailto:` URI, or with `ACTION_SEND`/`ACTION_SEND_MULTIPLE` and a `mailto:` selector when there are attachments. `src/effect-ui-nitro/MailComposer.ts` wraps it as the `ComposeMail` and `IsMailAvailable` Commands (and `compose`/`isAvailable` plain Effects). `NitroApp` provides `MailComposer.layer`:

```ts
ClickedSend: ($) =>
  $.run(ComposeMail.make({ recipients: ["someone@example.com"], subject: "Hi", body: "<b>Hello</b>", isHtml: true, attachments: [uri] }).pipe(Command.match({
    onSuccess: ({ status }) => Message.Composed({ status }),
    onFailure: (error) => Message.Failed({ error: error._tag })
  })))
```

`status` is `sent`, `saved` or `cancelled` from iOS's composer. Android mail apps don't report anything, so there it's `undetermined` once the app comes back, as in Expo. On iOS the composer needs a Mail account, which the simulator never has: `isAvailable` is false, and `compose` opens a `mailto:` link instead (attachments can't go that way, and an HTML body goes as its text), resolving `undetermined`, or fails with `MailUnavailable` when no app takes `mailto:` (the simulator has no Mail app). On Android, `isAvailable` is whether an app handles `mailto:`, which the `<queries>` entry in the manifest lets it see. Attachments are `file://` URIs; on Android they go through `MailComposerFileProvider`, whose paths cover the app's files and cache directories, so a file elsewhere fails with `InvalidAttachment`, like a missing one. One composer opens at a time; a second fails with `AlreadyComposing`. Expo's `getClients` (listing mail apps) is left out. `src/demos/Mail.ts` composes plain, HTML and attached mail, and shows each typed failure.
## SMS

nitro-ui has no SMS API, so `Modules/SMS` is an app-local Nitro module modelled on `expo-sms`: `MFMessageComposeViewController` on iOS, the default messaging app on Android, opened with `ACTION_SENDTO` and an `smsto:` URI, or `ACTION_SEND` when there are attachments. `src/effect-ui-nitro/SMS.ts` wraps it as two Commands, `SendSMS` and `IsSMSAvailable`, and as plain Effects (`SMS.sendSMS(addresses, message, { attachments })`, `SMS.isAvailable`). `NitroApp` provides `SMS.layer`:

```ts
ClickedText: ($) =>
  $.run(SMS.SendSMS.make({ addresses: ["5550100"], message: "Hello", attachments: [{ uri: fileUri }] }).pipe(Command.match({
    onSuccess: ({ result }) => Message.Sent({ result }),
    onFailure: (error) => Message.Failed({ tag: error._tag })
  })))
```

`result` is `sent` or `cancelled` on iOS. Android's messaging app doesn't report back, so it's always `unknown` there, once the app comes back to the front. Failures are typed: `SMSUnavailable` (the device can't send texts: always on the iOS simulator, which has no Messages app), `SMSBadAttachment` (not a readable `file://` URI), `SMSAlreadyComposing` (one composer at a time) and `SMSFailed`. Attachments are `file://` URIs; the MIME type and file name default to the file's own. On Android they're shared through the image picker's FileProvider from `cache/SMS`, copied there first when they're elsewhere, and go to the default messaging app; several go as `ACTION_SEND_MULTIPLE`. Android availability means some app handles `smsto:`, which the manifest's `<queries>` entry lets it see. `src/demos/SMS.ts` shows one and three recipients, an image, cancelling and the failures.

## Calendar

nitro-ui has no calendar API, so `Modules/Calendar` is an app-local Nitro module modelled on the event half of `expo-calendar`: EventKit on iOS (`EKEventStore`, `EKCalendar`, `EKEvent` with `EKRecurrenceRule` and `EKAlarm`), with `EKEventEditViewController` and `EKEventViewController` presented over the frontmost screen for the system screens; on Android, `CalendarContract` through the ContentResolver (the Calendars, Events, Instances and Reminders tables), and the calendar app's own screens through `ACTION_INSERT` / `ACTION_EDIT` / `ACTION_VIEW`. `src/effect-ui-nitro/Calendar.ts` wraps it as Commands, `GetCalendarPermissions` / `RequestCalendarPermissions`, `GetCalendars`, `GetDefaultCalendar`, `CreateCalendar`, `DeleteCalendar`, `GetEvents`, `GetEvent`, `CreateEvent`, `UpdateEvent`, `DeleteEvent`, `CreateEventInCalendar`, `EditEventInCalendar` and `OpenEventInCalendar`, which `NitroApp` provides with `Calendar.layer`, and as plain Effects (`getEvents(start, end, calendarIds)`, `createEvent(event)`...). "Something changed" is the `onChange` Subscription (`EKEventStoreChanged`, a ContentObserver on Android).

```ts
ClickedAdd: ($) =>
  $.run(Calendar.CreateEvent.make({
    title: "Stand-up", startDate, endDate,
    recurrenceRule: { frequency: "weekly", occurrences: 10 },
    alarms: [{ relativeOffset: -15 }]
  }).pipe(Command.match({
    onSuccess: (event) => Message.Added({ id: event.id }),
    onFailure: (error) => Message.Failed({ error: error._tag }) // CalendarPermissionDenied, CalendarReadOnly, InvalidEventDates...
  }))),

subscriptions: ({ model }) => [model.granted && Calendar.onChange(() => Message.CalendarChanged())]
```

Permissions return the shared `PermissionResponse` for an `AccessLevel`, `full` or `write-only`. iOS 17 and later ask for each separately (`requestFullAccessToEvents`, `requestWriteOnlyAccessToEvents`); with write-only access an app can create events in the default calendar and open the add-event sheet, and everything that reads fails with `CalendarPermissionDenied`. Before iOS 17 both levels are the one legacy prompt. Android has no write-only access, so both levels ask for `READ_CALENDAR` and `WRITE_CALENDAR`, the same way `Modules/Permissions` asks. The usage strings are `NSCalendarsFullAccessUsageDescription`, `NSCalendarsWriteOnlyAccessUsageDescription` and the legacy `NSCalendarsUsageDescription` in `ios/NitroUI/Info.plist`; the permissions are in the manifest. Failures are typed: `CalendarPermissionDenied`, `CalendarNotFound`, `EventNotFound`, `CalendarReadOnly` (subscriptions, birthdays, shared calendars), `InvalidEventDates` (an end before the start, a missing date, an unknown time zone), `CalendarScreenOpen` (one system screen at a time), `CalendarUnavailable` (Android: no calendar app) and `CalendarFailed`.

Dates are `Date`s; an all-day event is stored as whole local days. A recurring event's occurrences share an `id` and are told apart by `startDate`: pass it as `instanceStartDate` to update or delete one occurrence (Android writes an exception event for it, as Expo does), or leave it out for the whole series. `CreateCalendar` adds a calendar in the default calendar's account on iOS (or a local one), and in a local account on Android, as Expo's `isLocalAccount` does, so an emulator with no Google account still has somewhere to put events. iOS's editor reports `saved` (with the event's ID), `canceled` or `deleted`, and the event screen `done`, `responded` or `deleted`; a swipe down is `canceled`. Android's calendar apps report nothing, so every screen there resolves `undetermined` when the app comes back, and Google Calendar's `ACTION_EDIT` falls back to the event's page, which has an edit button. On iOS 17 and later the add-event sheet needs no access; before 17, and for editing or showing an event on both platforms, it needs full access. Android can't move an event between calendars (each belongs to its account's sync adapter), so `calendarId` on update fails there.

Left out compared with Expo: reminders (a separate module), attendees (Expo's `getAttendeesForEventAsync` and friends), the BY-rules of a recurrence (`daysOfTheWeek`, `daysOfTheMonth`, `monthsOfTheYear`, `weeksOfTheYear`, `daysOfTheYear`, `setPositions`), absolute-date and location alarms, availability, organizer, URL, `futureEvents` spans when changing an occurrence on iOS (it changes that one or the whole series), `getSourcesAsync` and `updateCalendarAsync`. `src/demos/Calendar.ts` checks and asks for each access level, lists calendars, creates and deletes a demo calendar, creates, lists, moves and deletes an event, opens the system add, edit and event screens, counts changes, and shows two typed failures.
## Bluetooth

Expo has no Bluetooth package, so `Modules/Bluetooth` is an app-local Nitro module for Bluetooth Low Energy in the central role, shaped after `react-native-ble-plx`: CoreBluetooth on iOS (one `CBCentralManager` on its own dispatch queue, made lazily because making it is what shows the permission prompt), and `BluetoothLeScanner` and `BluetoothGatt` on Android, on a handler thread of their own. Android's GATT allows one outstanding operation per connection and drops a second one silently, so each connection runs its reads, writes, descriptor writes, MTU and RSSI requests through one queue, one at a time, each with a 10 second timeout; iOS queues them the same way so both behave alike. `src/effect-ui-nitro/Bluetooth.ts` wraps it as Commands (`GetState`, `GetPermissions`, `RequestPermissions`, `Connect`, `Disconnect`, `IsConnected`, `DiscoverServices`, `Read`, `Write`, `RequestMtu`, `ReadRssi`), Subscriptions (`onState`, `scan`, `onNotification`, `onDisconnect`) and plain Effects of the same names. `NitroApp` provides `Bluetooth.layer`:

```ts
ClickedDevice: ($, { id }) =>
  $.run(Bluetooth.Connect.make({ deviceId: id, timeoutMs: 10_000 }).pipe(Command.match({
    onSuccess: (device) => Message.Connected({ device }),
    onFailure: (error) => Message.Failed({ reason: `${error._tag}: ${error.reason}` })
  }))),
ClickedBattery: ($) =>
  $.run(Bluetooth.Read.make({ deviceId: $.model.deviceId, serviceUUID: "180f", characteristicUUID: "2a19" }).pipe(Command.match({
    onSuccess: (bytes) => Message.ReadBattery({ percent: bytes[0] ?? 0 }),
    onFailure: (error) => Message.Failed({ reason: error.reason })
  }))),

subscriptions: ({ model }) => [
  Bluetooth.onState((state) => Message.ChangedState({ state })),
  model.isScanning && Bluetooth.scan({
    serviceUUIDs: ["180d"],
    onDevice: (device) => Message.Found({ device }),
    onError: (error) => Message.ScanFailed({ reason: error.reason })
  })
]
```

The adapter state is ble-plx's six: `unknown`, `unsupported`, `unauthorized`, `poweredOff`, `poweredOn`, `resetting`. The permission is the shared `PermissionResponse`: `CBManager.authorization` on iOS; `BLUETOOTH_SCAN` and `BLUETOOTH_CONNECT` on Android 12 and later, `ACCESS_FINE_LOCATION` before that (`BLUETOOTH` and `BLUETOOTH_ADMIN` are granted at install), requested the way the Permissions module does. A scanned device has its id, name, RSSI, advertised service UUIDs, and manufacturer data as bytes; a scan stops when its Subscription does, and a new filter restarts it. Values are `Uint8Array`s (Nitro `ArrayBuffer`s natively), with `toHex`/`fromHex`, `toBase64`/`fromBase64` and `toUtf8`/`fromUtf8`. UUIDs go in short (`"2a19"`) or full and come out full and lowercase on both platforms. `onNotification` turns on notifications, or indications when that's all the characteristic has, and turns them off when it ends. Failures are typed: `BluetoothUnauthorized`, `BluetoothPoweredOff`, `BluetoothUnsupported`, `BluetoothDeviceNotFound`, `BluetoothConnectionFailed`, `BluetoothDisconnected`, `BluetoothTimeout`, `BluetoothCharacteristicNotFound`, and `BluetoothOperationFailed` with the platform's `status` (an ATT error, a `CBError` code, or a GATT status such as Android's 133).

Device ids differ: a `UUID` the iOS device made up for that peripheral, a MAC address on Android. iOS negotiates the MTU itself, so `RequestMtu` only reports it there; Android asks for it. iOS reports `unknown` for the state until the permission's been asked for, rather than prompting. The iOS simulator has no Bluetooth: it reports `unsupported` and every operation fails with `BluetoothUnsupported`. Classic Bluetooth, the peripheral role, bonding, background scanning and state restoration aren't ported. The usage string is `NSBluetoothAlwaysUsageDescription` in `ios/NitroUI/Info.plist`; the manifest has the Android permissions, with `BLUETOOTH_SCAN` marked `neverForLocation`. `src/demos/Bluetooth.ts` shows the state, the permission, scanning with filters, connecting, services, reading Device Name, Battery Level and Manufacturer Name, Battery Level notifications, RSSI, MTU, and three typed failures.

## Reminders

nitro-ui has no reminders API, so `Modules/Reminders` is an app-local Nitro module modelled on the reminder half of `expo-calendar`: EventKit on iOS (`EKReminder`, with reminder lists as `EKCalendar`s for `.reminder`, `fetchReminders(matching:)` with the incomplete, completed and all-reminders predicates, due and start dates as date components, priority, completion and `EKAlarm`s). It keeps its own `EKEventStore` and shares no native code with `Modules/Calendar`: the two only share the framework, and a separate store keeps each module self-contained. `src/effect-ui-nitro/Reminders.ts` wraps it as Commands, `IsRemindersAvailable`, `GetRemindersPermissions` / `RequestRemindersPermissions`, `GetReminderLists`, `GetDefaultReminderList`, `CreateReminderList`, `DeleteReminderList`, `GetReminders`, `GetReminder`, `CreateReminder`, `UpdateReminder` and `DeleteReminder`, which `NitroApp` provides with `Reminders.layer`, and as plain Effects (`getReminders({ status, listIds, startDate, endDate })`, `createReminder(reminder)`...). "Something changed" is the `onChange` Subscription (`EKEventStoreChanged`, which also fires for calendar changes: EventKit keeps both in one store).

```ts
ClickedAdd: ($) =>
  $.run(Reminders.CreateReminder.make({
    title: "Buy milk", dueDate, priority: "high",
    alarms: [{ relativeOffset: -15 }]
  }).pipe(Command.match({
    onSuccess: (reminder) => Message.Added({ id: reminder.id }),
    onFailure: (error) => Message.Failed({ error: error._tag }) // RemindersPermissionDenied, InvalidReminder, RemindersUnsupported...
  }))),
ClickedDone: ($, { id }) => $.run(Reminders.UpdateReminder.make({ id, completed: true }).pipe(/* ... */)),

subscriptions: ({ model }) => [model.granted && Reminders.onChange(() => Message.RemindersChanged())]
```

Permissions return the shared `PermissionResponse`. iOS 17 and later ask with `requestFullAccessToReminders` (reminders have no write-only access); before 17, `requestAccess(to: .reminder)`. The usage strings are `NSRemindersFullAccessUsageDescription` and the legacy `NSRemindersUsageDescription` in `ios/NitroUI/Info.plist`. `GetReminders` takes a `status`, `incomplete` (the default), `completed` or `all`: the dates bound the due date of incomplete reminders and the completion date of completed ones, as EventKit's predicates do, and `all` ignores them. Incomplete reminders come by due date, undated last; completed ones newest first. Priority is `none`, `high`, `medium` or `low` (EventKit's 1–4, 5 and 6–9; writing stores 1, 5 or 9, as the Reminders app does). `allDay` stores the dates as days. On update, `null` empties `notes`, `url`, `startDate` or `dueDate`, and `completed: true` sets `completionDate`. Failures are typed: `RemindersPermissionDenied`, `ReminderListNotFound`, `ReminderNotFound`, `ReminderListReadOnly`, `InvalidReminder` (no title, a start after the due date, a URL or color that doesn't parse), `RemindersUnsupported` and `RemindersFailed`.

Android has no system reminders store and no public API for one (Google Tasks and Keep keep theirs private), and Expo's reminders are iOS-only too. The module doesn't fake them with calendar events or a third-party app: on Android `isAvailable` is false, every other call fails with `RemindersUnsupported`, and `onChange` sends nothing. The manifest needs nothing.

Left out compared with Expo: recurrence rules, location and time zone on reminders, location alarms, setting `completionDate` directly (completing sets it), `creationDate`/`lastModifiedDate` are read-only, and `getSourcesAsync`. `src/demos/Reminders.ts` checks availability and access, asks for access, lists reminder lists, creates and deletes a demo list, creates, lists (incomplete and completed today), completes, moves and deletes a reminder, counts changes, and shows three typed failures; on Android each button shows `RemindersUnsupported`.
## SVG

nitro-ui has no SVG and Expo has no SVG package of its own (it uses `react-native-svg`), so `Modules/Svg` is an app-local native view, `SvgView`, that draws one SVG document as vectors: [SwiftDraw](https://github.com/swhitty/SwiftDraw) (zlib licence, a Swift package pinned in the module's `Package.swift`) parses it and draws with Core Graphics in the view's `draw(_:)` on iOS, and [AndroidSVG](https://github.com/BigBadaboom/androidsvg) (Apache 2.0, in the module's `android/build.gradle`) draws it on the view's `Canvas` in `onDraw` on Android. Both redraw from the vectors at the view's size and the screen's scale, so a drawing stays sharp at any size; neither caches a bitmap. CoreSVG, which UIKit uses for SVG in asset catalogs, is private API. `src/effect-ui-nitro/Svg.ts` has two layers on that one view:

- `Svg.image(h)` draws a document from markup (`{ xml }`, as react-native-svg's `SvgXml`) or a URI (`{ uri }`, `https://` or `file://`, as `SvgUri`), with expo-image's `contentFit` (`contain`, `cover`, `fill`) and `tintColor`, and `load` (the drawing's own size) and `error` events. The error is typed: `InvalidSvg` for markup the renderer can't parse, `SvgLoadFailed` (with the `uri`, and the HTTP `status` when the server answered) for one that couldn't be read.
- `Svg.svg(h)` holds shapes made from the model: `Svg.g`, `path`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon` and `text` (react-native-svg's `G`, `Path`...), each taking its geometry and `fill`, `stroke`, `strokeWidth`, `strokeDasharray`, `opacity`, `transform` and the rest. Shapes are elements without a native view: the host keeps them in its tree and, at each commit, writes a changed drawing out as SVG markup for the root's one native view. A chart is one view and one parse however many shapes it has, rather than a native view per shape, and the renderers stay the same for both layers.

```ts
view: (h, model) => [
  Svg.image(h)
    .source({ xml: starXml })
    .tintColor(Color.dynamic("#ff3b30", "#ff9f0a")) // follows dark mode
    .layout({ width: 48, height: 48 })
    .on("error", ({ error }) => Message.Failed({ error })), // InvalidSvg | SvgLoadFailed
  Svg.svg(h).viewBox([0, 0, 100, 100]).layout({ width: 120, height: 120 }).children(
    Svg.circle({ cx: 50, cy: 50, r: 40, fill: "none", stroke: Color.system.fill, strokeWidth: 10 }),
    Svg.circle({
      cx: 50, cy: 50, r: 40, fill: "none", stroke: Color.system.blue, strokeWidth: 10,
      strokeDasharray: [2 * Math.PI * 40 * model.progress, 1000],
      transform: "rotate(-90 50 50)"
    })
  )
]
```

Give either a size through layout: neither has an intrinsic size, and `aspectRatio` needs a `width` beside it. Colors take a `Color.dynamic` anywhere, the tint and shapes' paints included, and redraw when the scheme changes; shape colors are written as `#rrggbb` with a separate opacity, which every renderer reads. The tint replaces every non-transparent pixel with the color, keeping its alpha, as expo-image's does. Markup parses on the main thread as it's set, since it's an icon or a small chart; a URI is read and parsed off it, and a new source clears the old drawing at once. The two renderers differ at the edges: SwiftDraw rejects a document with neither a `width` nor a `viewBox` (`InvalidSvg`), where AndroidSVG draws it at its own size; text uses each platform's fonts; and SVG features beyond the static subset (animation, scripts, `foreignObject`) draw on neither. Shapes have no touch events, and gradients, clip paths, masks and `<use>` aren't shape elements yet (they work in markup). There are no Commands, so `NitroApp` provides nothing. `src/demos/Svg.ts` shows a tinted inline icon, a remote SVG, a file written with `FileSystem` and drawn from its `file://` URI, a drawing resized and refitted, four typed failures, and a progress ring and bar chart driven by buttons.

## Sheets

A stack screen with `presentation: "modal"` opens as a sheet: `UISheetPresentationController` on iOS, a Material `BottomSheetDialogFragment` on Android. nitro-ui-navigation 0.3.0 sets its fraction detents, initial detent, grabber and corner radius; the rest come from `Modules/NavigationSheet`, an app-local module that follows the sheet nitro-ui-navigation opened and sets them on it, after each layout (`navigation/Sheet.ts`, called from `StackHost.ts`). The names follow expo-router's sheet options:

```ts
screen
  .options({
    presentation: "modal",
    sheetAllowedDetents: [0.25, 0.5, 1],       // fractions, { height: 240 } points, or "fitToContents"
    sheetSelectedDetentIndex: model.detent,    // kept in the model; a change animates the sheet there
    sheetLargestUndimmedDetentIndex: 0,        // or "none" (default) / "last"
    sheetExpandsWhenScrolledToEdge: false,     // default true
    sheetDismissible: !model.hasDraft,         // default true
    sheetGrabberVisible: true,
    sheetCornerRadius: 24,
    background: Color.system.elevatedBackground
  })
  .on("sheetDetentChange", ({ index }) => Message.DetentChanged({ index })) // the person dragged it
  .on("sheetDismissAttempt", Message.TriedToClose())                          // blocked by sheetDismissible: false
```

Swiping a sheet closed is the stack's `pop` event, as before; close it from code by popping the model. Only drags send `sheetDetentChange` (UIKit doesn't report detents set from code, and Android follows), so the model that set the detent never hears its own change back. `"fitToContents"` measures the screen's first-level content after layout, so that content must not flex. Give a sheet `background: Color.system.elevatedBackground`: it follows dark mode and paints the safe-area padding too, so no strip shows at the bottom.

Platform differences:

- Android sheets rest at 3 heights at most (collapsed, half-expanded, expanded); more throws. iOS takes any number.
- A `{ height }` detent leaves out the bottom inset on both: UIKit's custom detents do, and on Android the navigation bar's height is added.
- Undimmed detents: iOS passes touches to the screen behind natively. Android's dialog window covers the screen, so the module clears its dim and forwards touches outside the sheet to the Activity.
- `sheetDismissible: false`: iOS sets `isModalInPresentation` and reports `presentationControllerDidAttemptToDismiss` (swipe down, tap outside). Android makes the dialog not cancelable (Material then stops the drag at the lowest detent) and reports a tap outside, Back, and a drag that started and ended at the lowest detent (a small drag up that settles back there counts too).
- `sheetExpandsWhenScrolledToEdge: false`: iOS's `prefersScrollingExpandsWhenScrolledToEdge`. Android's `isDraggableOnNestedScroll`, which also stops the list from pulling the sheet down at its top. On Android a sheet only follows a scroll view with `scrollProps({ isNestedScrollingEnabled: true })`.
- `sheetEdgeAttachedInCompactHeight` is iOS only (an iPhone in landscape); Android's sheets are always attached to the bottom edge.
- Without `sheetAllowedDetents`, nitro-ui-navigation opens full height on iOS and at half then full on Android; set them for the same sheet on both.

Left out compared with expo-router and react-native-screens: `sheetElevation` (nitro-ui-navigation keeps the sheet flat so Material doesn't lighten it in dark mode), `unstable_sheetFooter`, and per-detent dim amounts. `src/demos/Sheets.ts` opens each detent preset with the grabber, corner, opening-detent and dimming settings from its home screen, a model-driven sheet, a sheet that can't be closed, two scrolling lists, a text field in a fit-to-contents sheet, and sheets on sheets.

## Not done yet

The app opens on a list of every demo (`src/Demos.ts`). Stack Navigation and Tabs have their own navigators, so they open as sheets.

Android builds and runs (`bun run nitro-ui android --device <adb serial>` with `bun run start`), with these gaps: the text-input native module is an empty stub there (no secure entry, keyboard type, return key or focus/blur/submit events), SF Symbol icons don't show, and accessibility taps only register once per button.

There's no split-view navigator or glass, and Effect UI DevTools and Play tests aren't wired up.
