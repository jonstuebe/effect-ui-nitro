// Audio playback, recording and synthesis on nitro-audio-api: a public HTTPS
// sample and the demo's own recording, each in its own player, played at once
// if you like, plus an oscillator tone. The audio mode, every player action,
// the recorder and each failure show as text. The microphone permission goes
// through nitro-audio-api's AudioManager.
import { Command, UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Audio from "../effect-ui-nitro/Audio"
import * as Color from "../effect-ui-nitro/Color"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import type { PermissionResponse } from "../effect-ui-nitro/Permission"

const sampleUri = "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3"
const missingUri = "https://example.com/missing.mp3"

const PlayerId = Schema.Literals(["sample", "recording"])
type PlayerId = typeof PlayerId.Type

const Player = Schema.Struct({
  status: Schema.NullOr(Audio.PlayerStatus),
  finishes: Schema.Number,
  result: Schema.String
})
type Player = typeof Player.Type

const AudioDemoMessage = UiSchema.TaggedEnum({
  ClickedInterruption: {},
  ClickedSilentMode: {},
  ClickedAllowsRecording: {},
  SetMode: { text: Schema.String },
  ClickedLoad: { id: PlayerId },
  ClickedPlay: { id: PlayerId },
  ClickedPause: { id: PlayerId },
  ClickedSeek: { id: PlayerId, seconds: Schema.Number },
  ClickedVolume: { id: PlayerId },
  ClickedRate: { id: PlayerId },
  ClickedLoop: { id: PlayerId },
  ClickedRelease: { id: PlayerId },
  GotPlayerResult: { id: PlayerId, result: Schema.String },
  GotStatus: { status: Audio.PlayerStatus },
  ClickedCheckMicrophone: {},
  ClickedRequestMicrophone: {},
  ClickedTone: { frequency: Schema.Number, type: Audio.OscillatorType },
  GotTone: { text: Schema.String },
  GotPermission: { text: Schema.String },
  ClickedStartRecording: {},
  ClickedPauseRecording: {},
  ClickedResumeRecording: {},
  ClickedStopRecording: {},
  GotRecorderResult: { text: Schema.String },
  GotRecorderStatus: { status: Audio.RecorderStatus },
  Recorded: { recording: Audio.Recording },
  ClickedLoadMissing: {},
  ClickedPlayUnloaded: {},
  ClickedLoadBadScheme: {},
  GotFailure: { text: Schema.String }
})
type Msg = typeof AudioDemoMessage.Type

const interruptionModes = Audio.InterruptionMode.literals
const volumes = [1, 0.5, 0.2] as const
const rates = [1, 1.5, 2, 0.5] as const

const next = <A>(values: ReadonlyArray<A>, current: A): A => values[(values.indexOf(current) + 1) % values.length]!

const time = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`

const describePlayer = ({ finishes, status }: Player): string => {
  if (status === null) return "Not loaded."
  const state = status.error !== undefined
    ? `Error: ${status.error}`
    : !status.isLoaded
    ? "Loading…"
    : status.isBuffering
    ? "Buffering…"
    : status.playing
    ? "Playing"
    : "Paused"
  return [
    `${state}  ${time(status.currentTime)} / ${time(status.duration)}`,
    `volume ${status.volume.toFixed(1)} · rate ${status.playbackRate}x · loop ${status.loop ? "on" : "off"} · finished ${finishes}×`
  ].join("\n")
}

const describeRecorder = (status: Audio.RecorderStatus): string => {
  const seconds = `${(status.durationMillis / 1000).toFixed(1)} s`
  const level = status.metering === undefined ? "" : ` · level ${status.metering.toFixed(0)} dB`
  if (status.isRecording) return `Recording ${seconds}${level}`
  if (status.isPaused) return `Paused at ${seconds}`
  return status.url === undefined ? "Idle." : `Stopped. Last: ${seconds}`
}

const describeStartError = (error: Audio.StartRecordingError): string =>
  error._tag === "MicrophoneNotGranted"
    ? `MicrophoneNotGranted: ${error.response.status}, can ask again: ${error.response.canAskAgain ? "yes" : "no"}`
    : `RecordingFailed: ${error.reason}`

// Runs a player Command, reporting its outcome as the player's result line.
const playerCommand = <R>(id: PlayerId, done: string, command: Command.Unmatched<unknown, Audio.PlayerFailed, R, "Effect">) =>
  command.pipe(Command.match({
    onSuccess: () => AudioDemoMessage.GotPlayerResult({ id, result: done }),
    onFailure: ({ reason }) => AudioDemoMessage.GotPlayerResult({ id, result: `PlayerFailed: ${reason}` })
  }))

const failure = <R>(command: Command.Unmatched<unknown, Audio.PlayerFailed, R, "Effect">) =>
  command.pipe(Command.match({
    onSuccess: () => AudioDemoMessage.GotFailure({ text: "Succeeded?" }),
    onFailure: (error) => AudioDemoMessage.GotFailure({ text: `${error._tag} (${error.id}): ${error.reason}` })
  }))

const recorderCommand = <R>(done: string, command: Command.Unmatched<unknown, Audio.RecordingFailed, R, "Effect">) =>
  command.pipe(Command.match({
    onSuccess: () => AudioDemoMessage.GotRecorderResult({ text: done }),
    onFailure: ({ reason }) => AudioDemoMessage.GotRecorderResult({ text: `RecordingFailed: ${reason}` })
  }))

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg) =>
  h.view
    .layout({ flex: 1, paddingVertical: 10, paddingHorizontal: 12, alignItems: "center" })
    .style({ cornerRadius: 12, background: Color.system.fill })
    .on("press", onPress)
    .children(h.text.typography({ fontSize: 16, color: Color.system.blue }).children(label))

const Row = <Msg>(h: NitroUi.H<Msg>, ...buttons: ReadonlyArray<ReturnType<typeof Button<Msg>>>) =>
  h.view.layout({ flexDirection: "row", gap: 8 }).children(...buttons)

const Section = <Msg>(h: NitroUi.H<Msg>, title: string) =>
  h.text.layout({ marginTop: 12 }).typography({ fontSize: 13, color: Color.system.secondaryLabel }).children(title)

const Line = <Msg>(h: NitroUi.H<Msg>, text: string) => h.text.typography({ fontSize: 15 }).children(text)

const emptyPlayer: Player = { status: null, finishes: 0, result: "" }

export const AudioDemo = NitroUi.component({
  name: "AudioDemo",
  model: Schema.Struct({
    interruptionMode: Audio.InterruptionMode,
    playsInSilentMode: Schema.Boolean,
    allowsRecording: Schema.Boolean,
    modeResult: Schema.String,
    sample: Player,
    recording: Player,
    recordedUri: Schema.NullOr(Schema.String),
    permission: Schema.String,
    recorder: Audio.RecorderStatus,
    recorderResult: Schema.String,
    tone: Schema.String,
    failure: Schema.String
  }),
  message: AudioDemoMessage
}).make({
  init: () => ({
    interruptionMode: "mixWithOthers",
    playsInSilentMode: true,
    allowsRecording: false,
    modeResult: "Default mode: plays in silent mode, mixes with others, no recording.",
    sample: emptyPlayer,
    recording: emptyPlayer,
    recordedUri: null,
    permission: "Not checked yet.",
    recorder: { isRecording: false, isPaused: false, durationMillis: 0 },
    recorderResult: "",
    tone: "",
    failure: ""
  }),
  update: {
    // Each mode change sends the whole mode, so the text shows what's set.
    ClickedInterruption: ($) => {
      const interruptionMode = next(interruptionModes, $.model.interruptionMode)
      return $.evolve({ interruptionMode }).run(setMode({ ...$.model, interruptionMode }))
    },
    ClickedSilentMode: ($) => {
      const playsInSilentMode = !$.model.playsInSilentMode
      return $.evolve({ playsInSilentMode }).run(setMode({ ...$.model, playsInSilentMode }))
    },
    ClickedAllowsRecording: ($) => {
      const allowsRecording = !$.model.allowsRecording
      return $.evolve({ allowsRecording }).run(setMode({ ...$.model, allowsRecording }))
    },
    SetMode: ($, { text }) => $.evolve({ modeResult: text }),

    ClickedLoad: ($, { id }) => {
      const uri = id === "sample" ? sampleUri : $.model.recordedUri
      if (uri === null) return $.evolve({ [id]: { ...$.model[id], result: "Record something first." } })
      return $.evolve({ [id]: { ...emptyPlayer, result: "Loading…" } }).run(
        Audio.Load.make({ id, uri }).pipe(Command.match({
          onSuccess: (status) =>
            AudioDemoMessage.GotPlayerResult({ id, result: `Loaded: ${time(status.duration)} long.` }),
          onFailure: ({ reason }) => AudioDemoMessage.GotPlayerResult({ id, result: `PlayerFailed: ${reason}` })
        }))
      )
    },
    ClickedPlay: ($, { id }) => $.run(playerCommand(id, "Play sent.", Audio.Play.make({ id }))),
    ClickedPause: ($, { id }) => $.run(playerCommand(id, "Pause sent.", Audio.Pause.make({ id }))),
    ClickedSeek: ($, { id, seconds }) =>
      $.run(playerCommand(id, `Seeked to ${time(seconds)}.`, Audio.SeekTo.make({ id, seconds }))),
    ClickedVolume: ($, { id }) => {
      const volume = next<number>(volumes, $.model[id].status?.volume ?? 1)
      return $.run(playerCommand(id, `Volume set to ${volume}.`, Audio.SetVolume.make({ id, volume })))
    },
    ClickedRate: ($, { id }) => {
      const rate = next<number>(rates, $.model[id].status?.playbackRate ?? 1)
      return $.run(playerCommand(id, `Rate set to ${rate}x.`, Audio.SetPlaybackRate.make({ id, rate })))
    },
    ClickedLoop: ($, { id }) => {
      const loop = !($.model[id].status?.loop ?? false)
      return $.run(playerCommand(id, `Loop ${loop ? "on" : "off"}.`, Audio.SetLoop.make({ id, loop })))
    },
    ClickedRelease: ($, { id }) =>
      $.evolve({ [id]: { ...emptyPlayer, result: "Released." } }).run(
        Audio.Release.make({ id }).pipe(Command.map(() => AudioDemoMessage.GotPlayerResult({ id, result: "Released." })))
      ),
    GotPlayerResult: ($, { id, result }) => $.evolve({ [id]: { ...$.model[id], result } }),
    GotStatus: ($, { status }) => {
      const id = status.id as PlayerId
      const player = $.model[id]
      return $.evolve({ [id]: { ...player, status, finishes: player.finishes + (status.didJustFinish ? 1 : 0) } })
    },

    ClickedCheckMicrophone: ($) => $.run(permission(Audio.GetMicrophonePermission.make())),
    ClickedRequestMicrophone: ($) => $.run(permission(Audio.RequestMicrophonePermission.make())),
    ClickedTone: ($, { frequency, type }) =>
      $.run(Audio.PlayTone.make({ frequency, durationMs: 600, type }).pipe(Command.match({
        onSuccess: () => AudioDemoMessage.GotTone({ text: `Played ${frequency} Hz ${type}.` }),
        onFailure: ({ reason }) => AudioDemoMessage.GotTone({ text: `ToneFailed: ${reason}` })
      }))),
    GotTone: ($, { text }) => $.evolve({ tone: text }),
    GotPermission: ($, { text }) => $.evolve({ permission: text }),
    ClickedStartRecording: ($) =>
      $.evolve({ recorderResult: "Starting…" }).run(
        Audio.StartRecording.make({ quality: "high", isMeteringEnabled: true }).pipe(Command.match({
          onSuccess: () => AudioDemoMessage.GotRecorderResult({ text: "Recording started." }),
          onFailure: (error) => AudioDemoMessage.GotRecorderResult({ text: describeStartError(error) })
        }))
      ),
    ClickedPauseRecording: ($) => $.run(recorderCommand("Recording paused.", Audio.PauseRecording.make())),
    ClickedResumeRecording: ($) => $.run(recorderCommand("Recording resumed.", Audio.ResumeRecording.make())),
    ClickedStopRecording: ($) =>
      $.run(Audio.StopRecording.make().pipe(Command.match({
        onSuccess: (recording) => AudioDemoMessage.Recorded({ recording }),
        onFailure: ({ reason }) => AudioDemoMessage.GotRecorderResult({ text: `RecordingFailed: ${reason}` })
      }))),
    GotRecorderResult: ($, { text }) => $.evolve({ recorderResult: text }),
    GotRecorderStatus: ($, { status }) => $.evolve({ recorder: status }),
    // The new file goes straight into the recording player, ready to play.
    Recorded: ($, { recording }) =>
      $.evolve({
        recordedUri: recording.uri,
        recorderResult: `Saved ${(recording.durationMillis / 1000).toFixed(1)} s to …${recording.uri.slice(-24)}`,
        recording: { ...emptyPlayer, result: "Loading…" }
      }).run(
        Audio.Load.make({ id: "recording", uri: recording.uri }).pipe(Command.match({
          onSuccess: (status) =>
            AudioDemoMessage.GotPlayerResult({ id: "recording", result: `Loaded: ${time(status.duration)} long.` }),
          onFailure: ({ reason }) =>
            AudioDemoMessage.GotPlayerResult({ id: "recording", result: `PlayerFailed: ${reason}` })
        }))
      ),

    ClickedLoadMissing: ($) =>
      $.evolve({ failure: "Loading a missing file…" }).run(failure(Audio.Load.make({ id: "missing", uri: missingUri }))),
    ClickedPlayUnloaded: ($) => $.run(failure(Audio.Play.make({ id: "nothing" }))),
    ClickedLoadBadScheme: ($) => $.run(failure(Audio.Load.make({ id: "ftp", uri: "ftp://example.com/song.mp3" }))),
    GotFailure: ($, { text }) => $.evolve({ failure: text })
  },
  subscriptions: () => [
    Audio.onPlayerStatus("sample", (status): Msg => AudioDemoMessage.GotStatus({ status })),
    Audio.onPlayerStatus("recording", (status): Msg => AudioDemoMessage.GotStatus({ status })),
    Audio.onRecorderStatus({ intervalMs: 200, onStatus: (status): Msg => AudioDemoMessage.GotRecorderStatus({ status }) }),
    // Leaving the demo stops its players.
    Audio.releaseOnStop<Msg>(["sample", "recording", "missing"])
  ],
  view: (h, model) => {
    const playerControls = (id: PlayerId, title: string) => {
      const player = model[id]
      return [
        Section(h, title),
        Line(h, describePlayer(player)),
        ...(player.result === "" ? [] : [Line(h, player.result)]),
        Row(
          h,
          Button(h, "Load", AudioDemoMessage.ClickedLoad({ id })),
          Button(h, "Play", AudioDemoMessage.ClickedPlay({ id })),
          Button(h, "Pause", AudioDemoMessage.ClickedPause({ id }))
        ),
        Row(
          h,
          Button(h, "Seek 0:00", AudioDemoMessage.ClickedSeek({ id, seconds: 0 })),
          Button(h, id === "sample" ? "Seek 1:00" : "Seek 0:02", AudioDemoMessage.ClickedSeek({ id, seconds: id === "sample" ? 60 : 2 })),
          Button(h, "Release", AudioDemoMessage.ClickedRelease({ id }))
        ),
        Row(
          h,
          Button(h, `Vol ${player.status?.volume.toFixed(1) ?? "1.0"}`, AudioDemoMessage.ClickedVolume({ id })),
          Button(h, `Rate ${player.status?.playbackRate ?? 1}x`, AudioDemoMessage.ClickedRate({ id })),
          Button(h, `Loop ${player.status?.loop ? "on" : "off"}`, AudioDemoMessage.ClickedLoop({ id }))
        )
      ]
    }
    return h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "nitro-audio-api: an AudioContext decodes each source and plays it through a buffer source and gain node; AudioRecorder records. Both players can play at once."
        ),
        Section(h, "AUDIO MODE"),
        Line(h, model.modeResult),
        Row(h, Button(h, `Interruption: ${model.interruptionMode}`, AudioDemoMessage.ClickedInterruption())),
        Row(
          h,
          Button(h, `Silent mode: ${model.playsInSilentMode ? "plays" : "muted"}`, AudioDemoMessage.ClickedSilentMode()),
          Button(h, `Recording: ${model.allowsRecording ? "allowed" : "off"}`, AudioDemoMessage.ClickedAllowsRecording())
        ),
        ...playerControls("sample", "HTTPS SAMPLE (SOUNDHELIX SONG 1)"),
        Section(h, "RECORDER"),
        Line(h, model.permission),
        Line(h, describeRecorder(model.recorder)),
        ...(model.recorderResult === "" ? [] : [Line(h, model.recorderResult)]),
        Row(
          h,
          Button(h, "Check microphone", AudioDemoMessage.ClickedCheckMicrophone()),
          Button(h, "Request microphone", AudioDemoMessage.ClickedRequestMicrophone())
        ),
        Row(
          h,
          Button(h, "Record", AudioDemoMessage.ClickedStartRecording()),
          Button(h, "Pause", AudioDemoMessage.ClickedPauseRecording()),
          Button(h, "Resume", AudioDemoMessage.ClickedResumeRecording()),
          Button(h, "Stop", AudioDemoMessage.ClickedStopRecording())
        ),
        ...playerControls("recording", "RECORDING PLAYER"),
        Section(h, "WEB AUDIO: OSCILLATOR"),
        ...(model.tone === "" ? [] : [Line(h, model.tone)]),
        Row(
          h,
          Button(h, "A4 sine", AudioDemoMessage.ClickedTone({ frequency: 440, type: "sine" })),
          Button(h, "C5 square", AudioDemoMessage.ClickedTone({ frequency: 523.25, type: "square" })),
          Button(h, "E5 saw", AudioDemoMessage.ClickedTone({ frequency: 659.25, type: "sawtooth" }))
        ),
        Section(h, "FAILURES"),
        ...(model.failure === "" ? [] : [Line(h, model.failure)]),
        Row(h, Button(h, "Load a missing URL (fails)", AudioDemoMessage.ClickedLoadMissing())),
        Row(h, Button(h, "Play an unloaded player (fails)", AudioDemoMessage.ClickedPlayUnloaded())),
        Row(h, Button(h, "Load an ftp:// URI (fails)", AudioDemoMessage.ClickedLoadBadScheme()))
      )
    )
  }
})

const describeMode = (mode: Required<Audio.AudioMode>) =>
  `${mode.interruptionMode}, silent mode ${mode.playsInSilentMode ? "plays" : "muted"}, recording ${mode.allowsRecording ? "allowed" : "off"}`

const setMode = (mode: Required<Audio.AudioMode>) =>
  Audio.SetAudioMode.make({
    interruptionMode: mode.interruptionMode,
    playsInSilentMode: mode.playsInSilentMode,
    allowsRecording: mode.allowsRecording
  }).pipe(Command.match({
    onSuccess: () => AudioDemoMessage.SetMode({ text: `Mode set: ${describeMode(mode)}.` }),
    onFailure: ({ reason }) => AudioDemoMessage.SetMode({ text: `AudioModeFailed: ${reason}` })
  }))

const permission = <R>(command: Command.Unmatched<PermissionResponse, Audio.MicrophonePermissionFailed, R, "Effect">) =>
  command.pipe(Command.match({
    onSuccess: ({ canAskAgain, status }) =>
      AudioDemoMessage.GotPermission({ text: `Microphone: ${status}, can ask again: ${canAskAgain ? "yes" : "no"}` }),
    onFailure: ({ reason }) => AudioDemoMessage.GotPermission({ text: `MicrophonePermissionFailed: ${reason}` })
  }))
