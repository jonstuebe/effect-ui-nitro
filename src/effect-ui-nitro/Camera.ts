// A camera preview element and a Command that takes a picture with it.
// nitro-ui 0.3.0 has no camera, so the native side is the app-local view in
// Modules/Camera (AVFoundation on iOS, CameraX on Android), modelled on
// expo-camera's `CameraView`.
//
// `Camera.view(h)` shows the preview; it runs while it's on screen and
// reports `ready` and `mountError` events. It never asks for permission:
// request `camera` with `Permissions.Request` first. `TakePicture` is a
// `Command.Service`: issue `Camera.TakePicture.make({})` and map the result
// with `Command.match`. The app provides `Camera.layer` (NitroApp does).
import { Command, View } from "@effect/ui"
import { Effect, Schema } from "effect"
import { defaultId, find, tag } from "./elements/CameraHost"
import type { NitroNode } from "./NitroHost"
import type * as NitroUi from "./NitroUi"
import type { Themed } from "./Color"

/** The camera facing the person (`front`) or facing away (`back`). */
export const Facing = Schema.Literals(["front", "back"])
export type Facing = typeof Facing.Type

/** The flash for pictures: `auto` fires it in low light. Ignored by cameras without one. */
export const FlashMode = Schema.Literals(["off", "on", "auto"])
export type FlashMode = typeof FlashMode.Type

/**
 * Why the camera couldn't start, or stopped:
 * - `unavailable`: no camera faces that way. The iOS simulator has none at all.
 * - `permission`: the app isn't allowed to use the camera yet.
 * - `configuration`: the system refused the camera (another app has it, a
 *   device policy) or it failed while running.
 * - `timeout`: the camera opened but sent no frames within 10 seconds
 *   (Android). It stays open, so `ready` still follows if frames come late.
 */
export const MountErrorCode = Schema.Literals(["unavailable", "permission", "configuration", "timeout"])
export type MountErrorCode = typeof MountErrorCode.Type

export interface ReadyPayload {}

export interface MountErrorPayload {
  readonly code: MountErrorCode
  readonly message: string
}

export interface CameraEvents {
  /** The preview is showing frames: on mount, and again after switching cameras or coming back on screen. */
  readonly ready: ReadyPayload
  /** The camera couldn't start, or stopped on an error. */
  readonly mountError: MountErrorPayload
}

/** A picture, as a JPEG in the app's cache directory. */
export const Picture = Schema.Struct({
  /** A `file://` URI, ready for an `Image` source. */
  uri: Schema.String,
  /** In pixels, upright. */
  width: Schema.Number,
  height: Schema.Number
})
export type Picture = typeof Picture.Type

/**
 * No picture: no camera with that id is on screen, the camera isn't running
 * or showing frames yet, or the capture failed or didn't finish within 15
 * seconds (Android).
 */
export class TakePictureFailed extends Schema.TaggedError<TakePictureFailed>()("TakePictureFailed", {
  reason: Schema.String
}) {}

/** `Camera.view(h)`: a void element, so it has no `children`. */
export class CameraElement<
  out Msg,
  out R = never
> extends View.ElementBuilder<Msg, R, CameraEvents, NitroNode, typeof tag> {
  declare readonly "~With"?: CameraElement<Msg, R | this["~Add"]>

  /** Give it a size: `flex`, a `height`, or `aspectRatio` together with a `width` such as "100%"; `aspectRatio` alone gives it no height. */
  layout(layout: NitroUi.Layout): this {
    return this.prop("layout", layout)
  }

  style(style: Themed<NitroUi.Style>): this {
    return this.prop("style", style)
  }

  /** Which camera `TakePicture({ camera })` means. Defaults to `"default"`. */
  id(id: string): this {
    return this.prop("id", id)
  }

  /** Defaults to `back`. Switching restarts the preview, which is `ready` again after. */
  facing(facing: Facing): this {
    return this.prop("facing", facing)
  }

  /** Defaults to `off`. */
  flash(mode: FlashMode): this {
    return this.prop("flash", mode)
  }

  /**
   * From 0 (none, the default) to 1 (the camera's maximum; capped at 10x
   * on iOS).
   */
  zoom(zoom: number): this {
    return this.prop("zoom", zoom)
  }
}

/** A live camera preview. Takes `h` to fix the message type. */
export const view = <Msg>(_h: NitroUi.H<Msg>): CameraElement<Msg> => new CameraElement<Msg>(tag)

/**
 * Takes a picture with the mounted camera `camera` (default `"default"`),
 * using its flash and zoom. `quality` is the JPEG quality, from 0 to 1
 * (default 1).
 */
export const takePicture = (
  options: { readonly camera?: string | undefined; readonly quality?: number | undefined } = {}
): Effect.Effect<Picture, TakePictureFailed> =>
  Effect.suspend(() => {
    const id = options.camera ?? defaultId
    const camera = find(id)
    if (camera === undefined) {
      return Effect.fail(new TakePictureFailed({ reason: `No camera "${id}" is on screen.` }))
    }
    return Effect.tryPromise({
      try: () => camera.takePicture({ quality: Math.min(Math.max(options.quality ?? 1, 0), 1) }),
      catch: (error) => new TakePictureFailed({ reason: nativeReason(error) })
    }).pipe(Effect.map(({ uri, width, height }) => ({ uri, width, height })))
  })

/** Takes a picture with a mounted camera. Pictures go one at a time per camera; check `h.isRunning(TakePicture)`. */
export class TakePicture extends Command.Service<TakePicture>()("effect-ui-nitro/Camera/TakePicture", {
  args: {
    camera: Schema.optional(Schema.String),
    quality: Schema.optional(Schema.Number)
  },
  success: Picture,
  error: TakePictureFailed
}) {
  static readonly layer = this.toLayer((options) => takePicture(options))
}

/** Every camera Command. */
export type Services = TakePicture

/** The live camera Commands, on the native view. */
export const layer = TakePicture.layer

/**
 * The native error's own message. Nitro prefixes it with the method
 * (`CameraView.takePicture(...): `) on iOS, and on Android it's the
 * exception's whole description, its class name and stack trace included.
 */
const nativeReason = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  const firstLine = message.split("\n")[0]!
  return firstLine
    .replace(/^CameraView\.takePicture\(\.\.\.\):\s*/, "")
    .replace(/^[\w.$]+(Exception|Error):\s*/, "")
}
