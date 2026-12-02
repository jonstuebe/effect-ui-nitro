// The video player as an element and a Command: the model holds the
// source, playing, muted, loop, controls and fit, the view's events report
// status, playing, time and the end back into it, and the seek buttons
// issue `Seek`, whose result comes back as a line of text. The native side
// is Modules/Video.
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Color from "../effect-ui-nitro/Color"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import * as Video from "../effect-ui-nitro/Video"

// Public test streams: a 10-second MP4 from ExoPlayer's test media, Apple's
// HLS sample, and a file that isn't there (the bucket answers 403).
const sources = {
  mp4: "https://storage.googleapis.com/exoplayer-test-media-1/mp4/android-screens-10s.mp4",
  hls: "https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_ts/master.m3u8",
  broken: "https://storage.googleapis.com/exoplayer-test-media-0/does-not-exist.mp4"
} as const

const SourceId = Schema.Literals(["mp4", "hls", "broken"])
type SourceId = typeof SourceId.Type

const sourceTitles: { readonly [K in SourceId]: string } = { mp4: "Short MP4", hls: "HLS", broken: "Broken URL" }

const VideoDemoMessage = UiSchema.TaggedEnum({
  ClickedSource: { source: SourceId },
  ClickedShowVideo: {},
  ClickedHideVideo: {},
  ClickedPlay: {},
  ClickedMuted: {},
  ClickedLoop: {},
  ClickedControls: {},
  ClickedFit: {},
  ClickedSeekBy: { seconds: Schema.Number },
  ClickedSeekNearEnd: {},
  ClickedSeekMissing: {},
  StatusChanged: { status: Video.Status, message: Schema.optional(Schema.String) },
  PlayingChanged: { isPlaying: Schema.Boolean },
  TimeUpdated: { currentTime: Schema.Number, duration: Schema.Number, bufferedPosition: Schema.Number },
  PlayedToEnd: {},
  Seeked: { currentTime: Schema.Number },
  SeekFailed: { reason: Schema.String }
})

const fits = Video.ContentFit.literals

const seek = (args: Parameters<typeof Video.Seek.make>[0]) =>
  Video.Seek.make(args).pipe(Command.match({
    onSuccess: ({ currentTime }) => VideoDemoMessage.Seeked({ currentTime }),
    onFailure: ({ reason }) => VideoDemoMessage.SeekFailed({ reason })
  }))

// Without `onPress`, the button is dimmed and does nothing.
const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg | undefined) => {
  const box = h.view
    .layout({ flex: 1, paddingVertical: 10, paddingHorizontal: 8, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill, opacity: onPress === undefined ? 0.5 : 1 })
  return (onPress === undefined ? box : box.on("press", onPress))
    .children(h.text.typography({ fontSize: 15, color: Color.system.blue }).children(label))
}

const seconds = (value: number): string => `${value.toFixed(1)} s`

export const VideoDemo = NitroUi.component({
  name: "VideoDemo",
  model: Schema.Struct({
    shown: Schema.Boolean,
    source: SourceId,
    playing: Schema.Boolean,
    muted: Schema.Boolean,
    loop: Schema.Boolean,
    nativeControls: Schema.Boolean,
    contentFit: Video.ContentFit,
    status: Video.Status,
    error: Schema.optional(Schema.String),
    currentTime: Schema.Number,
    duration: Schema.Number,
    bufferedPosition: Schema.Number,
    ends: Schema.Number,
    seekResult: Schema.String
  }),
  message: VideoDemoMessage
}).make({
  init: () => ({
    shown: true,
    source: "mp4" as const,
    playing: false,
    muted: false,
    loop: false,
    nativeControls: true,
    contentFit: "contain" as const,
    status: "idle" as const,
    currentTime: 0,
    duration: 0,
    bufferedPosition: 0,
    ends: 0,
    seekResult: "No seek yet."
  }),
  update: {
    // A new source starts from the beginning, paused.
    ClickedSource: ($, { source }) =>
      $.evolve({ source, playing: false, error: undefined, currentTime: 0, duration: 0, bufferedPosition: 0, ends: 0 }),
    ClickedShowVideo: ($) => $.evolve({ shown: true }),
    // Unmounting releases the player; a new view starts over.
    ClickedHideVideo: ($) =>
      $.evolve({ shown: false, playing: false, status: "idle", currentTime: 0, duration: 0, bufferedPosition: 0 }),
    ClickedPlay: ($) => $.evolve({ playing: !$.model.playing }),
    ClickedMuted: ($) => $.evolve({ muted: !$.model.muted }),
    ClickedLoop: ($) => $.evolve({ loop: !$.model.loop }),
    ClickedControls: ($) => $.evolve({ nativeControls: !$.model.nativeControls }),
    ClickedFit: ($) => $.evolve({ contentFit: fits[(fits.indexOf($.model.contentFit) + 1) % fits.length]! }),
    ClickedSeekBy: ($, { seconds }) => $.run(seek({ to: $.model.currentTime + seconds })),
    ClickedSeekNearEnd: ($) => $.run(seek({ to: Math.max($.model.duration - 2, 0) })),
    // The typed failure path: no video with this id is on screen.
    ClickedSeekMissing: ($) => $.run(seek({ video: "missing", to: 0 })),
    StatusChanged: ($, { status, message }) => $.evolve({ status, error: message }),
    // The native controls, the end and errors change it too; the model follows.
    PlayingChanged: ($, { isPlaying }) => $.evolve({ playing: isPlaying }),
    TimeUpdated: ($, { currentTime, duration, bufferedPosition }) =>
      $.evolve({ currentTime, duration, bufferedPosition }),
    PlayedToEnd: ($) => $.evolve({ ends: $.model.ends + 1 }),
    Seeked: ($, { currentTime }) => $.evolve({ seekResult: `Seeked to ${seconds(currentTime)}.` }),
    SeekFailed: ($, { reason }) => $.evolve({ seekResult: `Couldn't seek: ${reason}` })
  },
  view: (h, model) => {
    const { shown, source, playing, muted, loop, nativeControls, contentFit, status, error } = model
    const idle = !h.isRunning(Video.Seek)
    return h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "AVPlayer on iOS, Media3 ExoPlayer on Android. The buttons set the model; the player's events write back into it."
        ),
        h.view.layout({ flexDirection: "row", gap: 8 }).children(
          ...SourceId.literals.map((id) =>
            Button(h, `${id === source ? "● " : ""}${sourceTitles[id]}`, VideoDemoMessage.ClickedSource({ source: id }))
          )
        ),
        shown &&
          Video.view(h)
            // A definite width: nitro-ui's layout doesn't derive a height
            // from aspectRatio and a stretched width, so the view was 0 tall.
            .layout({ width: "100%", aspectRatio: 16 / 9 })
            .style({ cornerRadius: 12 })
            .source(sources[source])
            .playing(playing)
            .muted(muted)
            .loop(loop)
            .nativeControls(nativeControls)
            .contentFit(contentFit)
            .timeUpdateInterval(0.5)
            .on("statusChange", (event) =>
              VideoDemoMessage.StatusChanged(
                event.status === "error" ? { status: "error", message: event.error.message } : { status: event.status }
              )
            )
            .on("playingChange", ({ isPlaying }) => VideoDemoMessage.PlayingChanged({ isPlaying }))
            .on("timeUpdate", ({ currentTime, duration, bufferedPosition }) =>
              VideoDemoMessage.TimeUpdated({ currentTime, duration, bufferedPosition })
            )
            .on("playToEnd", VideoDemoMessage.PlayedToEnd()),
        h.text.typography({ fontSize: 15 }).children(
          `Status: ${status}${error === undefined ? "" : ` (${error})`}`
        ),
        h.text.typography({ fontSize: 15 }).children(
          `Playing: ${playing ? "yes" : "no"} · Time: ${seconds(model.currentTime)} / ${seconds(model.duration)} · Buffered: ${seconds(model.bufferedPosition)}`
        ),
        h.text.typography({ fontSize: 15 }).children(`Reached the end: ${model.ends} time${model.ends === 1 ? "" : "s"}`),
        h.view.layout({ flexDirection: "row", gap: 8 }).children(
          Button(h, playing ? "Pause" : "Play", VideoDemoMessage.ClickedPlay()),
          Button(h, `Muted: ${muted ? "on" : "off"}`, VideoDemoMessage.ClickedMuted()),
          Button(h, `Loop: ${loop ? "on" : "off"}`, VideoDemoMessage.ClickedLoop())
        ),
        h.view.layout({ flexDirection: "row", gap: 8 }).children(
          Button(h, `Controls: ${nativeControls ? "on" : "off"}`, VideoDemoMessage.ClickedControls()),
          Button(h, `Fit: ${contentFit}`, VideoDemoMessage.ClickedFit()),
          shown
            ? Button(h, "Hide video", VideoDemoMessage.ClickedHideVideo())
            : Button(h, "Show video", VideoDemoMessage.ClickedShowVideo())
        ),
        h.view.layout({ flexDirection: "row", gap: 8 }).children(
          Button(h, "−5 s", idle ? VideoDemoMessage.ClickedSeekBy({ seconds: -5 }) : undefined),
          Button(h, "+5 s", idle ? VideoDemoMessage.ClickedSeekBy({ seconds: 5 }) : undefined),
          Button(h, "Near end", idle ? VideoDemoMessage.ClickedSeekNearEnd() : undefined),
          Button(h, "Seek missing", idle ? VideoDemoMessage.ClickedSeekMissing() : undefined)
        ),
        h.text.typography({ fontSize: 15 }).children(idle ? model.seekResult : "Seeking…")
      )
    )
  }
})
