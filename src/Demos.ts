// The app's home screen: a list of every demo, so one build shows them all.
//
// It's a stack navigator kept in the model. Demos without their own
// navigation are pushed as ordinary screens with a back button. The stack
// and tabs demos run their own navigator, so they open as a modal sheet
// instead; swipe it down to come back.
import { UiSchema } from "@effect/ui"
import { Schema } from "effect"
import { Counter } from "./Counter"
import { EnvironmentDemo } from "./demos/Environment"
import { FileSystemDemo } from "./demos/FileSystem"
import { ImageDemo } from "./demos/Image"
import { ScrollList } from "./demos/ScrollList"
import { SecureStoreDemo } from "./demos/SecureStore"
import { ShareDemo } from "./demos/Share"
import { ClipboardDemo } from "./demos/Clipboard"
import { PermissionsDemo } from "./demos/Permissions"
import { HapticsDemo } from "./demos/Haptics"
import { SensorsDemo } from "./demos/Sensors"
import { CameraDemo } from "./demos/Camera"
import { ImagePickerDemo } from "./demos/ImagePicker"
import { MediaLibraryDemo } from "./demos/MediaLibrary"
import { AudioDemo } from "./demos/Audio"
import { VideoDemo } from "./demos/Video"
import { LocationDemo } from "./demos/Location"
import { NotificationsDemo } from "./demos/Notifications"
import { GlassDemo } from "./demos/Glass"
import { BiometricsDemo } from "./demos/Biometrics"
import { KeepAwakeDemo } from "./demos/KeepAwake"
import { ScreenOrientationDemo } from "./demos/ScreenOrientation"
import { HoldLaunchSplash, SplashScreenDemo } from "./demos/SplashScreen"
import { TrackingTransparencyDemo } from "./demos/TrackingTransparency"
import { SqliteSpikeDemo } from "./demos/SqliteSpike"
import { StatusBarDemo } from "./demos/StatusBar"
import { MailDemo } from "./demos/Mail"
import { SMSDemo } from "./demos/SMS"
import { CalendarDemo } from "./demos/Calendar"
import { BluetoothDemo } from "./demos/Bluetooth"
import { RemindersDemo } from "./demos/Reminders"
import { SvgDemo } from "./demos/Svg"
import { SheetsDemo } from "./demos/Sheets"
import { StackNavigation } from "./demos/StackNavigation"
import { TabsDemo } from "./demos/Tabs"
import { SignIn } from "./demos/TextInput"
import * as Color from "./effect-ui-nitro/Color"
import * as Stack from "./effect-ui-nitro/navigation/Stack"
import * as NitroUi from "./effect-ui-nitro/NitroUi"

const DemoId = Schema.Literals(["counter", "scrollList", "textInput", "image", "environment", "share", "stack", "tabs", "clipboard", "fileSystem", "secureStore", "permissions", "haptics", "sensors", "camera", "imagePicker", "mediaLibrary", "audio", "video", "location", "notifications", "glass", "biometrics", "keepAwake", "screenOrientation", "splashScreen", "trackingTransparency", "sqliteSpike", "statusBar", "mail", "sms", "calendar", "bluetooth", "reminders", "svg", "sheets"])
type DemoId = typeof DemoId.Type

interface Demo {
  readonly title: string
  readonly detail: string
  /**
   * `card` is pushed. Demos with their own navigator open as a sheet:
   * `sheet` rests at half or full height, `fullSheet` at full height only
   * (a tab bar belongs at the bottom of the screen, and on Android a
   * half-height sheet keeps its content full height, below the fold).
   */
  readonly presentation: "card" | "sheet" | "fullSheet"
}

const sheetHeights = { sheet: [0.5, 1], fullSheet: [1] } as const

// Every DemoId must have an entry, so a new demo can't be left out of the list.
const demos: { readonly [K in DemoId]: Demo } = {
  counter: { title: "Counter", detail: "Messages, a Command and a Subscription", presentation: "card" },
  scrollList: { title: "Scroll & List", detail: "200 rows, recycling, end reached", presentation: "card" },
  textInput: { title: "Text Input", detail: "Controlled fields and the keyboard", presentation: "card" },
  image: { title: "Image", detail: "Remote, bundled and SF Symbol images", presentation: "card" },
  environment: { title: "Environment", detail: "Safe area, color scheme, window size", presentation: "card" },
  share: { title: "Share", detail: "The native share sheet, as a Command", presentation: "card" },
  stack: { title: "Stack Navigation", detail: "Push, pop and native back", presentation: "sheet" },
  tabs: { title: "Tabs", detail: "Native tab bar with kept state", presentation: "fullSheet" },
  clipboard: { title: "Clipboard", detail: "Copy, check and paste, with change events", presentation: "card" },
  fileSystem: { title: "File System", detail: "Read, write, list and download files", presentation: "card" },
  secureStore: { title: "Secure Store", detail: "Encrypted key-value storage, as Commands", presentation: "card" },
  permissions: { title: "Permissions", detail: "Check, request and Settings, for every kind", presentation: "card" },
  haptics: { title: "Haptics", detail: "Impact, notification and selection feedback", presentation: "card" },
  sensors: { title: "Sensors", detail: "Accelerometer, gyroscope, magnetometer, barometer", presentation: "card" },
  camera: { title: "Camera", detail: "Live preview, flip, flash, zoom and a picture", presentation: "card" },
  imagePicker: { title: "Image Picker", detail: "Pick photos and videos, or take a photo", presentation: "card" },
  mediaLibrary: { title: "Media Library", detail: "Save, list and album photos and videos", presentation: "card" },
  audio: { title: "Audio", detail: "nitro-audio-api: play a URL, record, tones", presentation: "card" },
  video: { title: "Video", detail: "Play, pause, mute, loop, fit and seek a stream", presentation: "card" },
  location: { title: "Location", detail: "Position, watching, heading and geocoding", presentation: "card" },
  notifications: { title: "Notifications", detail: "Schedule, cancel and tap local notifications", presentation: "card" },
  glass: { title: "Liquid Glass", detail: "nitro-ui-glass: a glass card and merging shapes", presentation: "card" },
  biometrics: { title: "Biometrics", detail: "Face ID, Touch ID and BiometricPrompt", presentation: "card" },
  keepAwake: { title: "Keep Awake", detail: "Tags, a Subscription, and the screen kept on", presentation: "card" },
  screenOrientation: { title: "Screen Orientation", detail: "Live orientation, locks and unlock", presentation: "card" },
  splashScreen: { title: "Splash Screen", detail: "Hold the launch screen, then hide it with a fade", presentation: "card" },
  trackingTransparency: { title: "Tracking Transparency", detail: "Ask to track, and the advertising ID", presentation: "card" },
  sqliteSpike: { title: "SQLite Spike", detail: "nitro-sqlite alpha: sync, async, listener", presentation: "card" },
  statusBar: { title: "Status Bar", detail: "Style, hide and show, as part of the view", presentation: "card" },
  mail: { title: "Mail", detail: "Compose an email, with HTML and attachments", presentation: "card" },
  sms: { title: "SMS", detail: "Compose a text, with recipients and an image", presentation: "card" },
  calendar: { title: "Calendar", detail: "Calendars, events and the system event editor", presentation: "card" },
  bluetooth: { title: "Bluetooth", detail: "BLE state, scan, connect, services and reads", presentation: "card" },
  reminders: { title: "Reminders", detail: "Reminder lists and reminders (iOS only)", presentation: "card" },
  svg: { title: "SVG", detail: "Inline, remote and file SVG, tint, errors, shapes", presentation: "card" },
  sheets: { title: "Sheets", detail: "Detents, dimming, dismissal and a model-driven sheet", presentation: "card" }
}

const order = DemoId.literals

export const Route = UiSchema.TaggedEnum({
  Index: {},
  Demo: { id: DemoId }
})
export type Route = typeof Route.Type

export const DemosMessage = UiSchema.TaggedEnum({
  Opened: { id: DemoId },
  WentBack: { count: Schema.Number }
})

const Row = <Msg>(h: NitroUi.H<Msg>, demo: Demo, onPress: Msg) =>
  h.view
    .layout({ paddingVertical: 12, paddingHorizontal: 20, flexDirection: "row", alignItems: "center", gap: 12 })
    .style({ background: Color.system.secondaryGroupedBackground })
    .on("press", onPress)
    .children(
      h.view.layout({ flex: 1, gap: 2 }).children(
        h.text.typography({ fontSize: 17 }).children(demo.title),
        h.text.typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(demo.detail)
      ),
      h.text.typography({ fontSize: 17, color: Color.system.chevron }).children(
        demo.presentation !== "card" ? "↑" : "›"
      )
    )

export const Demos = NitroUi.component({
  name: "Demos",
  model: Schema.Struct({ stack: Stack.schema(Route) }),
  message: DemosMessage
}).make({
  // The app holds the splash at launch (src/index.ts); this hides it as the Splash Screen demo's setting says.
  init: ($) => $.set({ stack: Stack.make(Route.Index()) }).run(HoldLaunchSplash.make()),
  update: {
    Opened: ($, { id }) => $.evolve({ stack: (stack) => Stack.push(stack, Route.Demo({ id })) }),
    WentBack: ($, { count }) => $.evolve({ stack: (stack) => Stack.pop(stack, count) })
  },
  view: (h, model) => {
    // One demo's content. Each is a whole component with its own model, so
    // it starts fresh every time it opens and its state goes when it closes.
    const content = (id: DemoId) => {
      switch (id) {
        case "counter":
          return Counter(h, {})
        case "scrollList":
          return ScrollList(h, {})
        case "textInput":
          return SignIn(h, {})
        case "image":
          return ImageDemo(h, {})
        case "environment":
          return EnvironmentDemo(h, {})
        case "share":
          return ShareDemo(h, {})
        case "stack":
          return StackNavigation(h, {})
        case "tabs":
          return TabsDemo(h, {})
        case "clipboard":
          return ClipboardDemo(h, {})
        case "fileSystem":
          return FileSystemDemo(h, {})
        case "secureStore":
          return SecureStoreDemo(h, {})
        case "permissions":
          return PermissionsDemo(h, {})
        case "haptics":
          return HapticsDemo(h, {})
        case "sensors":
          return SensorsDemo(h, {})
        case "camera":
          return CameraDemo(h, {})
        case "imagePicker":
          return ImagePickerDemo(h, {})
        case "mediaLibrary":
          return MediaLibraryDemo(h, {})
        case "audio":
          return AudioDemo(h, {})
        case "video":
          return VideoDemo(h, {})
        case "location":
          return LocationDemo(h, {})
        case "notifications":
          return NotificationsDemo(h, {})
        case "glass":
          return GlassDemo(h, {})
        case "biometrics":
          return BiometricsDemo(h, {})
        case "keepAwake":
          return KeepAwakeDemo(h, {})
        case "screenOrientation":
          return ScreenOrientationDemo(h, {})
        case "splashScreen":
          return SplashScreenDemo(h, {})
        case "trackingTransparency":
          return TrackingTransparencyDemo(h, {})
        case "sqliteSpike":
          return SqliteSpikeDemo(h, {})
        case "statusBar":
          return StatusBarDemo(h, {})
        case "mail":
          return MailDemo(h, {})
        case "sms":
          return SMSDemo(h, {})
        case "calendar":
          return CalendarDemo(h, {})
        case "bluetooth":
          return BluetoothDemo(h, {})
        case "reminders":
          return RemindersDemo(h, {})
        case "svg":
          return SvgDemo(h, {})
        case "sheets":
          return SheetsDemo(h, {})
      }
    }
    return Stack.view(h, model.stack, {
      onPop: (count) => DemosMessage.WentBack({ count }),
      screen: (screen, route) =>
        Route.match(route, {
          Index: () =>
            screen.options({ title: "Demos", largeTitle: true, contentUnderBars: true }).children(
              // Scrolls: the list outgrows one screen as demos are added. It
              // runs under the bars; its automatic content insets keep rows clear.
              h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
                h.view.layout({ marginTop: 12, gap: 1 }).style({ background: Color.system.separator }).children(
                  order.map((id) => Row(h, demos[id], DemosMessage.Opened({ id })))
                ),
                h.text
                  .layout({ marginTop: 12, marginHorizontal: 20, marginBottom: 32 })
                  .typography({ fontSize: 13, color: Color.system.secondaryLabel })
                  .children("Sheets (↑) have their own navigation: swipe down to close.")
              )
            ),
          Demo: ({ id }) => {
            const demo = demos[id]
            return screen
              .options({
                title: demo.title,
                presentation: demo.presentation === "card" ? "card" : "modal",
                headerShown: demo.presentation === "card",
                // Set explicitly so both platforms behave the same: nitro-ui's
                // default is full height only on iOS, but half and full on Android.
                ...(demo.presentation !== "card"
                  ? {
                    sheetAllowedDetents: [...sheetHeights[demo.presentation]],
                    sheetInitialDetentIndex: 0,
                    sheetGrabberVisible: true,
                    // Opaque, on the screen itself so it also covers the safe-area
                    // padding: iOS 26 shows its glass behind see-through sheet content.
                    background: Color.system.elevatedBackground
                  }
                  : {})
              })
              .children(h.view.layout({ flex: 1 }).children(content(id)))
          }
        })
    })
  }
})
