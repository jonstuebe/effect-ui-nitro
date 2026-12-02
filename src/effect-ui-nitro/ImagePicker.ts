// The system image and video pickers as Effect UI Commands. nitro-ui 0.3.0
// has no picker API, so the native side is the app-local module in
// Modules/ImagePicker, modelled on expo-image-picker.
//
// Each picker is a `Command.Service`: components issue
// `ImagePicker.LaunchImageLibrary.make({ mediaTypes: "images" })` and map the
// result with `Command.match`, the app provides `ImagePicker.layer` (NitroApp
// does), and a story or test can swap one in with `toLayer(...)`. The same
// pickers are plain Effects too (`launchImageLibrary`, `launchCamera`).
import { Command } from "@effect/ui"
import { ImagePicker as NativeImagePicker } from "app-imagepicker"
import { Effect, Layer, Schema } from "effect"
import { PermissionResponse } from "./Permission"
import * as Permissions from "./Permissions"

/** What the library picker offers: Expo's `mediaTypes`, as one value. */
export const MediaTypes = Schema.Literals(["images", "videos", "all"])
export type MediaTypes = typeof MediaTypes.Type

/** A picked image or video, copied into the app's cache directory. */
export const ImagePickerAsset = Schema.Struct({
  /** A `file://` URI in the app's cache directory. It stays until the system clears the cache. */
  uri: Schema.String,
  /** In pixels, upright: EXIF or video rotation is already applied. */
  width: Schema.Number,
  height: Schema.Number,
  type: Schema.Literals(["image", "video"]),
  /** The original file name, when the platform gives one. */
  fileName: Schema.optional(Schema.String),
  /** In bytes, of the copied file. */
  fileSize: Schema.optional(Schema.Number),
  mimeType: Schema.optional(Schema.String),
  /** A video's length, in milliseconds. */
  duration: Schema.optional(Schema.Number)
})
export type ImagePickerAsset = typeof ImagePickerAsset.Type

/**
 * How the picker closed. Cancelling isn't a failure: `canceled` is true and
 * `assets` is empty. Otherwise `assets` holds what was picked, in order.
 */
export const ImagePickerResult = Schema.Struct({
  canceled: Schema.Boolean,
  assets: Schema.Array(ImagePickerAsset)
})
export type ImagePickerResult = typeof ImagePickerResult.Type

/**
 * The picker couldn't open or its files couldn't be copied: bad options, no
 * screen, a picker already open, or (camera) no camera on this device.
 */
export class ImagePickerFailed extends Schema.TaggedError<ImagePickerFailed>()("ImagePickerFailed", {
  reason: Schema.String
}) {}

/**
 * The camera permission was refused. `permission.canAskAgain` false means
 * only Settings can change it (`Permissions.OpenSettings`).
 */
export class CameraPermissionDenied extends Schema.TaggedError<CameraPermissionDenied>()("CameraPermissionDenied", {
  permission: PermissionResponse
}) {}

export interface LibraryOptions {
  /** `images` (default), `videos` or `all`. */
  readonly mediaTypes?: MediaTypes | undefined
  /** Let the person pick more than one. Default false. */
  readonly allowsMultipleSelection?: boolean | undefined
  /** With `allowsMultipleSelection`, the most they may pick; 0 (default) for no limit. */
  readonly selectionLimit?: number | undefined
  /**
   * Image compression, 0 to 1. At 1 (default) the original file is copied
   * unchanged, so an iPhone photo stays HEIC; below 1 images are re-encoded
   * as JPEG. Videos are always copied unchanged.
   */
  readonly quality?: number | undefined
}

export interface CameraOptions {
  /** JPEG compression, 0 to 1. Default 1. */
  readonly quality?: number | undefined
}

let native: NativeImagePicker | undefined
const getNative = () => (native ??= new NativeImagePicker())

const checkQuality = (quality: number): Effect.Effect<void, ImagePickerFailed> =>
  quality >= 0 && quality <= 1
    ? Effect.void
    : Effect.fail(new ImagePickerFailed({ reason: `quality must be between 0 and 1, not ${quality}.` }))

const call = (
  method: string,
  run: (picker: NativeImagePicker) => Promise<ImagePickerResult>
): Effect.Effect<ImagePickerResult, ImagePickerFailed> =>
  Effect.tryPromise({
    try: () => run(getNative()),
    catch: (error) => new ImagePickerFailed({ reason: nativeReason(method, error) })
  }).pipe(Effect.map(({ canceled, assets }) => ({ canceled, assets: assets.map(copyAsset) })))

const copyAsset = ({ uri, width, height, type, fileName, fileSize, mimeType, duration }: ImagePickerAsset): ImagePickerAsset => ({
  uri,
  width,
  height,
  type,
  fileName,
  fileSize,
  mimeType,
  duration
})

/** Opens the photo library picker. Needs no permission. */
export const launchImageLibrary = (
  options: LibraryOptions = {}
): Effect.Effect<ImagePickerResult, ImagePickerFailed> => {
  const { mediaTypes = "images", allowsMultipleSelection = false, selectionLimit = 0, quality = 1 } = options
  if (!Number.isInteger(selectionLimit) || selectionLimit < 0) {
    return Effect.fail(
      new ImagePickerFailed({ reason: `selectionLimit must be a whole number, 0 or more, not ${selectionLimit}.` })
    )
  }
  return checkQuality(quality).pipe(
    Effect.andThen(
      call("launchImageLibrary", (picker) =>
        picker.launchImageLibrary({
          mediaTypes,
          selectionLimit: allowsMultipleSelection ? selectionLimit : 1,
          quality
        }))
    )
  )
}

/**
 * Asks for the camera permission when it hasn't been answered, then opens the
 * camera to take one photo. Fails with `CameraPermissionDenied` when it's refused.
 */
export const launchCamera = (
  options: CameraOptions = {}
): Effect.Effect<ImagePickerResult, ImagePickerFailed | CameraPermissionDenied> => {
  const { quality = 1 } = options
  return Effect.gen(function*() {
    yield* checkQuality(quality)
    const permission = yield* Permissions.request("camera").pipe(
      Effect.mapError(({ reason }) => new ImagePickerFailed({ reason }))
    )
    if (!permission.granted) return yield* new CameraPermissionDenied({ permission })
    return yield* call("launchCamera", (picker) => picker.launchCamera({ quality }))
  })
}

/**
 * Opens the photo library picker. One picker opens at a time: a second while
 * one is open fails with `ImagePickerFailed`; check
 * `h.isRunning(ImagePicker.LaunchImageLibrary)` to avoid issuing it.
 */
export class LaunchImageLibrary extends Command.Service<LaunchImageLibrary>()(
  "effect-ui-nitro/ImagePicker/LaunchImageLibrary",
  {
    args: {
      mediaTypes: Schema.optional(MediaTypes),
      allowsMultipleSelection: Schema.optional(Schema.Boolean),
      selectionLimit: Schema.optional(Schema.Number),
      quality: Schema.optional(Schema.Number)
    },
    success: ImagePickerResult,
    error: ImagePickerFailed
  }
) {
  static readonly layer = this.toLayer((options) => launchImageLibrary(options))
}

/** Takes a photo with the camera, asking for the permission first if needed. */
export class LaunchCamera extends Command.Service<LaunchCamera>()("effect-ui-nitro/ImagePicker/LaunchCamera", {
  args: { quality: Schema.optional(Schema.Number) },
  success: ImagePickerResult,
  error: Schema.Union([ImagePickerFailed, CameraPermissionDenied])
}) {
  static readonly layer = this.toLayer((options) => launchCamera(options))
}

/** Every image picker Command. */
export type Services = LaunchImageLibrary | LaunchCamera

/** The live image picker Commands, on the native module. */
export const layer = Layer.mergeAll(LaunchImageLibrary.layer, LaunchCamera.layer)

/**
 * The native error's own message. Nitro prefixes it with the method
 * (`ImagePicker.launchCamera(...): `) on iOS, and on Android it's the
 * exception's whole description, its class name and stack trace included.
 */
const nativeReason = (method: string, error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  const firstLine = message.split("\n")[0]!
  return firstLine
    .replace(new RegExp(`^ImagePicker\\.${method}\\(\\.\\.\\.\\):\\s*`), "")
    .replace(/^[\w.$]+(Exception|Error):\s*/, "")
}
