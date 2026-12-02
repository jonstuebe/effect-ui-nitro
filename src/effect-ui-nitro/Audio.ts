// Audio playback and recording as Effect UI Commands and Subscriptions.
// nitro-ui 0.3.0 has no audio API, so the native side is the app-local module
// in Modules/Audio: AVPlayer, AVAudioRecorder and AVAudioSession on iOS,
// Media3 ExoPlayer, MediaRecorder and audio focus on Android, modelled on
// expo-audio.
//
// Players are addressed by an id the app chooses, so several play at once:
// `Load` opens a source in a player, `Play`, `Pause`, `SeekTo`... control it,
// `Release` frees it, and `onPlayerStatus(id, ...)` reports its status. There's
// one recorder: `StartRecording` (which needs the microphone permission, from
// the Permissions module, and an audio mode with `allowsRecording`),
// `PauseRecording`, `ResumeRecording` and `StopRecording`, which hands back a
// `file://` URI a player can load. `onRecorderStatus` reports its progress.
//
// Each action is also a plain Effect (`load`, `play`...) for other Effects to
// build on.
import { Command, Subscription } from "@effect/ui"
import { Audio as NativeAudio, type ListenerSubscription } from "app-audio"
import { Effect, Layer, Queue, Schema, Stream } from "effect"
import { PermissionResponse } from "./Permission"
import * as Permissions from "./Permissions"

// Shapes

/**
 * How this app's audio mixes with other apps' audio. `mixWithOthers` plays
 * alongside it, `duckOthers` lowers it while this app plays, `doNotMix`
 * stops it.
 */
export const InterruptionMode = Schema.Literals(["mixWithOthers", "doNotMix", "duckOthers"])
export type InterruptionMode = typeof InterruptionMode.Type

/**
 * The app's audio session. Each field left out keeps its current value. Until
 * the app sets one, it's `playsInSilentMode: true`, `mixWithOthers`, and no
 * recording.
 */
export const AudioMode = Schema.Struct({
  /** iOS: play even when the silent switch is on. Android media ignores the ringer, so it has no effect there. */
  playsInSilentMode: Schema.optional(Schema.Boolean),
  interruptionMode: Schema.optional(InterruptionMode),
  /** Whether recording may start. On iOS it plays through the speaker, not the earpiece, while it's on. */
  allowsRecording: Schema.optional(Schema.Boolean)
})
export type AudioMode = typeof AudioMode.Type

/** A player's state, as in expo-audio's `AudioStatus`. Times are in seconds. */
export const PlayerStatus = Schema.Struct({
  id: Schema.String,
  /** Ready to play: the source opened and its duration is known. */
  isLoaded: Schema.Boolean,
  /** Sound is coming out. */
  playing: Schema.Boolean,
  /** Asked to play, but waiting for data. */
  isBuffering: Schema.Boolean,
  currentTime: Schema.Number,
  /** 0 until it's known. */
  duration: Schema.Number,
  volume: Schema.Number,
  loop: Schema.Boolean,
  playbackRate: Schema.Number,
  /** True in the one status sent when playback reaches the end (each lap, when looping). */
  didJustFinish: Schema.Boolean,
  /** Why playback stopped, when it failed after loading. */
  error: Schema.optional(Schema.String)
})
export type PlayerStatus = typeof PlayerStatus.Type

/**
 * `high`: AAC, 44.1 kHz, stereo, 128 kbps (expo-audio's `HIGH_QUALITY`).
 * `low`: AAC, 22.05 kHz, mono, 32 kbps, for speech. Both write an `.m4a`.
 */
export const RecordingQuality = Schema.Literals(["high", "low"])
export type RecordingQuality = typeof RecordingQuality.Type

/** The recorder's state, as in expo-audio's `RecorderState`. */
export const RecorderStatus = Schema.Struct({
  isRecording: Schema.Boolean,
  isPaused: Schema.Boolean,
  /** Recorded so far, pauses excluded. Stays at the last recording's length after it stops. */
  durationMillis: Schema.Number,
  /** The input level in dBFS, -160 (silence) to 0, when metering is on and a recording runs. */
  metering: Schema.optional(Schema.Number),
  /** The `file://` URI being written, or the last one written. */
  url: Schema.optional(Schema.String)
})
export type RecorderStatus = typeof RecorderStatus.Type

/** A finished recording. */
export const Recording = Schema.Struct({
  /** A `file://` URI in the app's cache directory. */
  uri: Schema.String,
  durationMillis: Schema.Number
})
export type Recording = typeof Recording.Type

// Errors

/** The system refused the audio session's mode. */
export class AudioModeFailed extends Schema.TaggedError<AudioModeFailed>()("AudioModeFailed", {
  reason: Schema.String
}) {}

/**
 * A player action failed: no player has the id, the source isn't an
 * `https://` or existing `file://` URI or couldn't be opened, or a value is
 * out of range.
 */
export class PlayerFailed extends Schema.TaggedError<PlayerFailed>()("PlayerFailed", {
  id: Schema.String,
  reason: Schema.String
}) {}

/**
 * A recorder action failed: the audio mode doesn't allow recording, one is
 * already running, nothing is recording, or nothing was captured.
 */
export class RecordingFailed extends Schema.TaggedError<RecordingFailed>()("RecordingFailed", {
  reason: Schema.String
}) {}

/**
 * The microphone permission isn't granted. Ask with
 * `Permissions.Request.make({ kind: "microphone" })`; when `canAskAgain` is
 * false, only Settings can grant it.
 */
export class MicrophoneNotGranted extends Schema.TaggedError<MicrophoneNotGranted>()("MicrophoneNotGranted", {
  response: PermissionResponse
}) {}

export const StartRecordingError = Schema.Union([RecordingFailed, MicrophoneNotGranted])
export type StartRecordingError = typeof StartRecordingError.Type

// Native

let native: NativeAudio | undefined
const getNative = () => (native ??= new NativeAudio())

/**
 * The native error's own message. Nitro prefixes it with the method
 * (`Audio.load(...): `) on iOS, and on Android it's the exception's whole
 * description, its class name and stack trace included.
 */
const nativeReason = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  const firstLine = message.split("\n")[0]!
  return firstLine
    .replace(/^Audio\.\w+\(\.\.\.\):\s*/, "")
    .replace(/^[\w.$]+(Exception|Error):\s*/, "")
}

const playerCall = <A>(id: string, run: (audio: NativeAudio) => A | Promise<A>): Effect.Effect<A, PlayerFailed> =>
  Effect.tryPromise({
    try: async () => run(getNative()),
    catch: (error) => new PlayerFailed({ id, reason: nativeReason(error) })
  })

const recorderCall = <A>(run: (audio: NativeAudio) => A | Promise<A>): Effect.Effect<A, RecordingFailed> =>
  Effect.tryPromise({
    try: async () => run(getNative()),
    catch: (error) => new RecordingFailed({ reason: nativeReason(error) })
  })

// Nitro structs carry no prototype, but optional fields come back as
// `undefined` keys: copy them so the result matches the schema exactly.
const toPlayerStatus = (status: PlayerStatus): PlayerStatus => ({
  id: status.id,
  isLoaded: status.isLoaded,
  playing: status.playing,
  isBuffering: status.isBuffering,
  currentTime: status.currentTime,
  duration: status.duration,
  volume: status.volume,
  loop: status.loop,
  playbackRate: status.playbackRate,
  didJustFinish: status.didJustFinish,
  ...(status.error === undefined ? {} : { error: status.error })
})

const toRecorderStatus = (status: RecorderStatus): RecorderStatus => ({
  isRecording: status.isRecording,
  isPaused: status.isPaused,
  durationMillis: status.durationMillis,
  ...(status.metering === undefined ? {} : { metering: status.metering }),
  ...(status.url === undefined ? {} : { url: status.url })
})

// Audio session

/** Configures the audio session: silent mode, mixing, and whether recording is allowed. */
export const setAudioMode = (mode: AudioMode): Effect.Effect<void, AudioModeFailed> =>
  Effect.tryPromise({
    try: () => getNative().setAudioMode(mode),
    catch: (error) => new AudioModeFailed({ reason: nativeReason(error) })
  })

// Players

/**
 * Opens `uri` (`https://`, `http://` or `file://`) in the player `id`,
 * replacing what it had, and succeeds with its status once it's ready to
 * play. Its status is reported every `updateIntervalMs` (default 500) while
 * it plays.
 */
export const load = (
  id: string,
  uri: string,
  options: { readonly updateIntervalMs?: number | undefined } = {}
): Effect.Effect<PlayerStatus, PlayerFailed> =>
  playerCall(id, (audio) => audio.load(id, uri, options.updateIntervalMs ?? 500)).pipe(Effect.map(toPlayerStatus))

/** Plays from the current time, or from the start when it had finished. */
export const play = (id: string): Effect.Effect<void, PlayerFailed> => playerCall(id, (audio) => audio.play(id))

export const pause = (id: string): Effect.Effect<void, PlayerFailed> => playerCall(id, (audio) => audio.pause(id))

export const seekTo = (id: string, seconds: number): Effect.Effect<void, PlayerFailed> =>
  playerCall(id, (audio) => audio.seekTo(id, seconds))

/** From 0 to 1. */
export const setVolume = (id: string, volume: number): Effect.Effect<void, PlayerFailed> =>
  playerCall(id, (audio) => audio.setVolume(id, volume))

export const setLoop = (id: string, loop: boolean): Effect.Effect<void, PlayerFailed> =>
  playerCall(id, (audio) => audio.setLoop(id, loop))

/** From 0.5 to 2, pitch corrected. */
export const setPlaybackRate = (id: string, rate: number): Effect.Effect<void, PlayerFailed> =>
  playerCall(id, (audio) => audio.setPlaybackRate(id, rate))

/** Stops and frees the player. Never fails: an unknown id has nothing to free. */
export const release = (id: string): Effect.Effect<void> =>
  Effect.sync(() => {
    try {
      getNative().release(id)
    } catch {
      // Nothing to free.
    }
  })

export const getStatus = (id: string): Effect.Effect<PlayerStatus, PlayerFailed> =>
  playerCall(id, (audio) => audio.getStatus(id)).pipe(Effect.map(toPlayerStatus))

// Recorder

/**
 * Starts recording to a new `.m4a` in the cache directory. Fails with
 * `MicrophoneNotGranted` unless the microphone permission is granted (this
 * doesn't prompt), and with `RecordingFailed` when the audio mode doesn't
 * allow recording or one is already running.
 */
export const startRecording = (
  options: { readonly quality?: RecordingQuality | undefined; readonly isMeteringEnabled?: boolean | undefined } = {}
): Effect.Effect<void, StartRecordingError> =>
  Permissions.get("microphone").pipe(
    Effect.mapError(({ reason }) => new RecordingFailed({ reason })),
    Effect.flatMap((response): Effect.Effect<void, StartRecordingError> =>
      response.granted
        ? recorderCall((audio) =>
          audio.startRecording({
            quality: options.quality ?? "high",
            isMeteringEnabled: options.isMeteringEnabled ?? false
          })
        )
        : Effect.fail(new MicrophoneNotGranted({ response }))
    )
  )

export const pauseRecording: Effect.Effect<void, RecordingFailed> = recorderCall((audio) => audio.pauseRecording())

export const resumeRecording: Effect.Effect<void, RecordingFailed> = recorderCall((audio) => audio.resumeRecording())

/** Finishes the file and succeeds with its URI and length. */
export const stopRecording: Effect.Effect<Recording, RecordingFailed> = recorderCall((audio) => audio.stopRecording())
  .pipe(Effect.map(({ uri, durationMillis }) => ({ uri, durationMillis })))

export const getRecorderStatus: Effect.Effect<RecorderStatus> = Effect.sync(() =>
  toRecorderStatus(getNative().getRecorderStatus())
)

// Commands

/** Configures the audio session. */
export class SetAudioMode extends Command.Service<SetAudioMode>()("effect-ui-nitro/Audio/SetAudioMode", {
  args: AudioMode.fields,
  success: Schema.Void,
  error: AudioModeFailed
}) {
  static readonly layer = this.toLayer((mode) => setAudioMode(mode))
}

/** Opens a source in the player `id`, and succeeds once it's ready to play. */
export class Load extends Command.Service<Load>()("effect-ui-nitro/Audio/Load", {
  args: { id: Schema.String, uri: Schema.String, updateIntervalMs: Schema.optional(Schema.Number) },
  success: PlayerStatus,
  error: PlayerFailed
}) {
  static readonly layer = this.toLayer(({ id, updateIntervalMs, uri }) => load(id, uri, { updateIntervalMs }))
}

export class Play extends Command.Service<Play>()("effect-ui-nitro/Audio/Play", {
  args: { id: Schema.String },
  success: Schema.Void,
  error: PlayerFailed
}) {
  static readonly layer = this.toLayer(({ id }) => play(id))
}

export class Pause extends Command.Service<Pause>()("effect-ui-nitro/Audio/Pause", {
  args: { id: Schema.String },
  success: Schema.Void,
  error: PlayerFailed
}) {
  static readonly layer = this.toLayer(({ id }) => pause(id))
}

export class SeekTo extends Command.Service<SeekTo>()("effect-ui-nitro/Audio/SeekTo", {
  args: { id: Schema.String, seconds: Schema.Number },
  success: Schema.Void,
  error: PlayerFailed
}) {
  static readonly layer = this.toLayer(({ id, seconds }) => seekTo(id, seconds))
}

export class SetVolume extends Command.Service<SetVolume>()("effect-ui-nitro/Audio/SetVolume", {
  args: { id: Schema.String, volume: Schema.Number },
  success: Schema.Void,
  error: PlayerFailed
}) {
  static readonly layer = this.toLayer(({ id, volume }) => setVolume(id, volume))
}

export class SetLoop extends Command.Service<SetLoop>()("effect-ui-nitro/Audio/SetLoop", {
  args: { id: Schema.String, loop: Schema.Boolean },
  success: Schema.Void,
  error: PlayerFailed
}) {
  static readonly layer = this.toLayer(({ id, loop }) => setLoop(id, loop))
}

export class SetPlaybackRate extends Command.Service<SetPlaybackRate>()("effect-ui-nitro/Audio/SetPlaybackRate", {
  args: { id: Schema.String, rate: Schema.Number },
  success: Schema.Void,
  error: PlayerFailed
}) {
  static readonly layer = this.toLayer(({ id, rate }) => setPlaybackRate(id, rate))
}

/** Stops and frees the player `id`. */
export class Release extends Command.Service<Release>()("effect-ui-nitro/Audio/Release", {
  args: { id: Schema.String },
  success: Schema.Void
}) {
  static readonly layer = this.toLayer(({ id }) => release(id))
}

/** Starts recording. Ask for the microphone with the Permissions Commands first. */
export class StartRecording extends Command.Service<StartRecording>()("effect-ui-nitro/Audio/StartRecording", {
  args: { quality: Schema.optional(RecordingQuality), isMeteringEnabled: Schema.optional(Schema.Boolean) },
  success: Schema.Void,
  error: StartRecordingError
}) {
  static readonly layer = this.toLayer((options) => startRecording(options))
}

export class PauseRecording extends Command.Service<PauseRecording>()("effect-ui-nitro/Audio/PauseRecording", {
  success: Schema.Void,
  error: RecordingFailed
}) {
  static readonly layer = this.toLayer(() => pauseRecording)
}

export class ResumeRecording extends Command.Service<ResumeRecording>()("effect-ui-nitro/Audio/ResumeRecording", {
  success: Schema.Void,
  error: RecordingFailed
}) {
  static readonly layer = this.toLayer(() => resumeRecording)
}

/** Finishes the recording, and succeeds with its `file://` URI and length. */
export class StopRecording extends Command.Service<StopRecording>()("effect-ui-nitro/Audio/StopRecording", {
  success: Recording,
  error: RecordingFailed
}) {
  static readonly layer = this.toLayer(() => stopRecording)
}

/** Every audio Command. */
export type Services =
  | SetAudioMode
  | Load
  | Play
  | Pause
  | SeekTo
  | SetVolume
  | SetLoop
  | SetPlaybackRate
  | Release
  | StartRecording
  | PauseRecording
  | ResumeRecording
  | StopRecording

/** The live audio Commands, on the native module. */
export const layer = Layer.mergeAll(
  SetAudioMode.layer,
  Load.layer,
  Play.layer,
  Pause.layer,
  SeekTo.layer,
  SetVolume.layer,
  SetLoop.layer,
  SetPlaybackRate.layer,
  Release.layer,
  StartRecording.layer,
  PauseRecording.layer,
  ResumeRecording.layer,
  StopRecording.layer
)

// Subscriptions

const listen = <A, Msg>(
  key: string,
  add: (audio: NativeAudio, onStatus: (status: A) => void) => ListenerSubscription,
  toMessage: (status: A) => Msg
): Subscription.Subscription<Msg> =>
  Subscription.make(
    key,
    Stream.callback<A>(
      (queue) =>
        Effect.acquireRelease(
          Effect.sync(() => add(getNative(), (status) => Queue.offerUnsafe(queue, status))),
          (subscription) => Effect.sync(() => subscription.remove())
        ),
      // Keep the latest few, so a burst can't drop the status that says it finished.
      { bufferSize: 16, strategy: "sliding" }
    ).pipe(Stream.map(toMessage))
  )

/**
 * Sends the player `id`'s status at each change (load, play, pause, seek,
 * finish...) and on each tick while it plays. The player needn't be loaded
 * yet: the Subscription hears it once it is.
 *
 * ```ts
 * subscriptions: () => [Audio.onPlayerStatus("sample", (status) => Message.GotStatus({ status }))]
 * ```
 */
export const onPlayerStatus = <Msg>(id: string, handler: (status: PlayerStatus) => Msg): Subscription.Subscription<Msg> =>
  listen<PlayerStatus, Msg>(
    `effect-ui-nitro/audio/player/${id}`,
    (audio, onStatus) => audio.addPlayerListener(id, onStatus),
    (status) => handler(toPlayerStatus(status))
  )

/**
 * Sends the recorder's status when it starts, every `intervalMs` (default
 * 250, at least 50) while a recording runs, and at each start, pause, resume
 * and stop.
 */
export const onRecorderStatus = <Msg>(options: {
  readonly intervalMs?: number
  readonly onStatus: (status: RecorderStatus) => Msg
}): Subscription.Subscription<Msg> => {
  const intervalMs = options.intervalMs ?? 250
  return listen<RecorderStatus, Msg>(
    `effect-ui-nitro/audio/recorder/${intervalMs}`,
    (audio, onStatus) => audio.addRecorderListener(intervalMs, onStatus),
    (status) => options.onStatus(toRecorderStatus(status))
  )
}

/**
 * Sends nothing, and releases the players `ids` when it stops: keep it in a
 * component's subscriptions to free its players when the component goes.
 */
export const releaseOnStop = <Msg>(ids: ReadonlyArray<string>): Subscription.Subscription<Msg> =>
  Subscription.make(
    `effect-ui-nitro/audio/releaseOnStop/${ids.join(",")}`,
    Stream.callback<Msg>(() =>
      Effect.acquireRelease(Effect.void, () => Effect.forEach(ids, release, { discard: true }))
    )
  )
