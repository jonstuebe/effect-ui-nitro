// A video player element and a Command that seeks it. nitro-ui 0.3.0 has no
// video, so the native side is the app-local view in Modules/Video (AVPlayer
// in an AVPlayerViewController on iOS, Media3 ExoPlayer in a PlayerView on
// Android), modelled on expo-video's `VideoView` and `VideoPlayer`.
//
// `Video.view(h)` is declarative: the model says what should play and how
// (`source`, `playing`, `muted`, `loop`, `nativeControls`, `contentFit`) and
// the view's events report back (`statusChange`, `playingChange`,
// `timeUpdate`, `playToEnd`). Seeking is a one-shot action rather than
// state, so it's the `Seek` Command, not a prop: issue
// `Video.Seek.make({ to: 30 })` and map the result with `Command.match`.
// The app provides `Video.layer` (NitroApp does).
import { Command, View } from "@effect/ui"
import { Effect, Schema } from "effect"
import { defaultId, find, tag } from "./elements/VideoHost"
import type { NitroNode } from "./NitroHost"
import type * as NitroUi from "./NitroUi"
import type { Themed } from "./Color"

/**
 * How the picture fills the view:
 * - `contain`: the whole picture, letterboxed (the default).
 * - `cover`: fills the view, cropping the picture's edges.
 * - `fill`: fills the view, stretching the picture.
 */
export const ContentFit = Schema.Literals(["contain", "cover", "fill"])
export type ContentFit = typeof ContentFit.Type

/**
 * What the player is doing, as expo-video's `VideoPlayerStatus`:
 * - `idle`: no source, or the view isn't in a window (the player is released there).
 * - `loading`: opening the source, or buffering.
 * - `readyToPlay`: it can play from the current time.
 * - `error`: the source couldn't load or play. It stays stopped until the source changes.
 */
export const Status = Schema.Literals(["idle", "loading", "readyToPlay", "error"])
export type Status = typeof Status.Type

/** Why the player stopped on `error`, in the platform's words. */
export interface PlayerError {
  readonly message: string
}

export type StatusChangePayload =
  | { readonly status: "idle" | "loading" | "readyToPlay" }
  | { readonly status: "error"; readonly error: PlayerError }

export interface PlayingChangePayload {
  readonly isPlaying: boolean
}

/** In seconds. */
export interface TimeUpdatePayload {
  readonly currentTime: number
  /** 0 until the source has loaded, and for live streams. */
  readonly duration: number
  /** The end of the buffered range ahead of `currentTime`. */
  readonly bufferedPosition: number
}

export interface PlayToEndPayload {}

export interface VideoEvents {
  readonly statusChange: StatusChangePayload
  /**
   * It started or stopped playing: by the `playing` prop, the native
   * controls, reaching the end, an error, or leaving the screen. Keep the
   * model's `playing` in step with it.
   */
  readonly playingChange: PlayingChangePayload
  /**
   * At `timeUpdateInterval` while playing, once the source has loaded (with
   * its duration), after each seek, and where it stops.
   */
  readonly timeUpdate: TimeUpdatePayload
  /** Playback reached the end; with `loop`, at the end of each pass. */
  readonly playToEnd: PlayToEndPayload
}

/** Where a seek landed, in seconds. */
export const SeekResult = Schema.Struct({ currentTime: Schema.Number })
export type SeekResult = typeof SeekResult.Type

/** No seek: no video with that id is on screen, it hasn't loaded, or another seek replaced it. */
export class SeekFailed extends Schema.TaggedError<SeekFailed>()("SeekFailed", {
  reason: Schema.String
}) {}

/** `Video.view(h)`: a void element, so it has no `children`. */
export class VideoElement<
  out Msg,
  out R = never
> extends View.ElementBuilder<Msg, R, VideoEvents, NitroNode, typeof tag> {
  declare readonly "~With"?: VideoElement<Msg, R | this["~Add"]>

  /** Give it a size: `flex`, a `height`, or `aspectRatio` (such as 16 / 9) together with a `width` such as "100%"; `aspectRatio` alone gives it no height. */
  layout(layout: NitroUi.Layout): this {
    return this.prop("layout", layout)
  }

  /** `cornerRadius` clips the picture on iOS only; Android's video surface ignores it. */
  style(style: Themed<NitroUi.Style>): this {
    return this.prop("style", style)
  }

  /** Which video `Seek({ video })` means. Defaults to `"default"`. */
  id(id: string): this {
    return this.prop("id", id)
  }

  /**
   * An `https://` (or `file://`) URL of an MP4 or an HLS (`.m3u8`) stream.
   * A new source starts from the beginning; `undefined` shows nothing.
   */
  source(url: string | undefined): this {
    return this.prop("source", url)
  }

  /** Defaults to `false`. Playing again after the end starts over. */
  playing(playing: boolean): this {
    return this.prop("playing", playing)
  }

  /** Defaults to `false`. */
  muted(muted: boolean): this {
    return this.prop("muted", muted)
  }

  /** Defaults to `false`. Starts over at the end, after `playToEnd`. */
  loop(loop: boolean): this {
    return this.prop("loop", loop)
  }

  /** The platform's play, pause and scrubbing controls. Defaults to `true`. */
  nativeControls(shown: boolean): this {
    return this.prop("nativeControls", shown)
  }

  /** Defaults to `contain`. */
  contentFit(fit: ContentFit): this {
    return this.prop("contentFit", fit)
  }

  /**
   * Seconds between `timeUpdate` events while playing. Defaults to 1; 0
   * turns them off. Without a `timeUpdate` handler there are none.
   */
  timeUpdateInterval(seconds: number): this {
    return this.prop("timeUpdateInterval", seconds)
  }
}

/** A video player. Takes `h` to fix the message type. */
export const view = <Msg>(_h: NitroUi.H<Msg>): VideoElement<Msg> => new VideoElement<Msg>(tag)

/**
 * Seeks the mounted video `video` (default `"default"`) to `to` seconds,
 * clamped to the video, and succeeds with where it landed: exactly on iOS,
 * the nearest frame ExoPlayer picks on Android.
 */
export const seek = (options: {
  readonly video?: string | undefined
  readonly to: number
}): Effect.Effect<SeekResult, SeekFailed> =>
  Effect.suspend(() => {
    const id = options.video ?? defaultId
    const video = find(id)
    if (video === undefined) {
      return Effect.fail(new SeekFailed({ reason: `No video "${id}" is on screen.` }))
    }
    return Effect.tryPromise({
      try: () => video.seekTo(options.to),
      catch: (error) => new SeekFailed({ reason: nativeReason(error) })
    }).pipe(Effect.map((currentTime) => ({ currentTime })))
  })

/**
 * Seeks a mounted video. A seek is something that happens once, not a
 * state the model holds (the time moves on its own while playing), so it's
 * a Command rather than a `currentTime` prop.
 */
export class Seek extends Command.Service<Seek>()("effect-ui-nitro/Video/Seek", {
  args: {
    video: Schema.optional(Schema.String),
    to: Schema.Number
  },
  success: SeekResult,
  error: SeekFailed
}) {
  static readonly layer = this.toLayer((options) => seek(options))
}

/** Every video Command. */
export type Services = Seek

/** The video Commands, on the native view. */
export const layer = Seek.layer

/**
 * The native error's own message. Nitro prefixes it with the method
 * (`VideoView.seekTo(...): `) on iOS, and on Android it's the exception's
 * whole description, its class name and stack trace included.
 */
const nativeReason = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  const firstLine = message.split("\n")[0]!
  return firstLine
    .replace(/^VideoView\.seekTo\(\.\.\.\):\s*/, "")
    .replace(/^[\w.$]+(Exception|Error):\s*/, "")
}
