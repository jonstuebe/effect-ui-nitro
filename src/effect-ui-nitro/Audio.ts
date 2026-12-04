// Audio playback, recording and synthesis as Effect UI Commands and
// Subscriptions, on Software Mansion's nitro-audio-api (react-native-audio-api's
// Web Audio engine for NitroUI).
//
// Playback runs through one shared `AudioContext`. A player is addressed by an
// id the app chooses, so several play at once: `Load` downloads (or reads) a
// source and decodes it into an `AudioBuffer`, and each `Play` starts a fresh
// `AudioBufferSourceNode` from the current position into the player's own
// `GainNode` (its volume). `Pause`, `SeekTo`, `SetLoop` and `SetPlaybackRate`
// restart or adjust that node; the position is tracked on the context's clock.
// `Release` frees the buffer. `onPlayerStatus(id, ...)` reports its status.
//
// There's one recorder, an `AudioRecorder` writing an `.m4a` to the cache
// directory: `StartRecording` (which needs the microphone permission and an
// audio mode with `allowsRecording`), `PauseRecording`, `ResumeRecording` and
// `StopRecording`, which hands back a `file://` URI a player can load.
// `onRecorderStatus` reports its progress and, when metering is on, the input
// level computed from the recorder's PCM buffers.
//
// `SetAudioMode` maps the old expo-audio style mode onto `AudioManager`'s iOS
// session options; the microphone permission goes through `AudioManager` too.
// `PlayTone` is a small Web Audio showcase: an oscillator through a gain
// envelope.
//
// Each action is also a plain Effect (`load`, `play`...) for other Effects to
// build on.
import { Command, Subscription } from "@effect/ui"
import { Effect, Layer, Queue, Schema, Stream } from "effect"
import {
  type AudioBuffer,
  type AudioBufferSourceNode,
  AudioContext,
  AudioManager,
  AudioRecorder,
  FileDirectory,
  FileFormat,
  FilePreset,
  type GainNode,
  type IOSOption,
  type PermissionStatus as NativePermissionStatus
} from "nitro-audio-api"
import { Platform } from "nitro-ui-core"
import { PermissionResponse } from "./Permission"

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
  /** iOS: play even when the silent switch is on (`playback`, else `ambient`). */
  playsInSilentMode: Schema.optional(Schema.Boolean),
  /** iOS only: Android's audio focus is left to nitro-audio-api. */
  interruptionMode: Schema.optional(InterruptionMode),
  /** Whether recording may start. On iOS it's `playAndRecord`, through the speaker. */
  allowsRecording: Schema.optional(Schema.Boolean)
})
export type AudioMode = typeof AudioMode.Type

/** A player's state. Times are in seconds. */
export const PlayerStatus = Schema.Struct({
  id: Schema.String,
  /** Ready to play: the source is decoded and its duration is known. */
  isLoaded: Schema.Boolean,
  /** Sound is coming out. */
  playing: Schema.Boolean,
  /** Downloading and decoding. A decoded buffer never stalls, so this is only true before `isLoaded`. */
  isBuffering: Schema.Boolean,
  currentTime: Schema.Number,
  /** 0 until it's known. */
  duration: Schema.Number,
  volume: Schema.Number,
  loop: Schema.Boolean,
  playbackRate: Schema.Number,
  /** True in the one status sent when playback reaches the end (each lap, when looping). */
  didJustFinish: Schema.Boolean,
  /** Why loading failed. */
  error: Schema.optional(Schema.String)
})
export type PlayerStatus = typeof PlayerStatus.Type

/**
 * `high`: nitro-audio-api's `FilePreset.High` (48 kHz AAC). `low`:
 * `FilePreset.Low`, for speech. Both write an `.m4a`.
 */
export const RecordingQuality = Schema.Literals(["high", "low"])
export type RecordingQuality = typeof RecordingQuality.Type

/** The recorder's state. */
export const RecorderStatus = Schema.Struct({
  isRecording: Schema.Boolean,
  isPaused: Schema.Boolean,
  /** Recorded so far, pauses excluded. Stays at the last recording's length after it stops. */
  durationMillis: Schema.Number,
  /** The input level in dBFS (RMS), -160 (silence) to 0, when metering is on and a recording runs. */
  metering: Schema.optional(Schema.Number),
  /** The `file://` URI of the last recording. */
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

export const OscillatorType = Schema.Literals(["sine", "square", "sawtooth", "triangle"])
export type OscillatorType = typeof OscillatorType.Type

// Errors

/** The system refused the audio session's mode. */
export class AudioModeFailed extends Schema.TaggedError<AudioModeFailed>()("AudioModeFailed", {
  reason: Schema.String
}) {}

/**
 * A player action failed: no player has the id, the source isn't an
 * `https://`, `http://` or `file://` URI or couldn't be downloaded or
 * decoded, or a value is out of range.
 */
export class PlayerFailed extends Schema.TaggedError<PlayerFailed>()("PlayerFailed", {
  id: Schema.String,
  reason: Schema.String
}) {}

/**
 * A recorder action failed: the audio mode doesn't allow recording, one is
 * already running, nothing is recording, or the file couldn't be written.
 */
export class RecordingFailed extends Schema.TaggedError<RecordingFailed>()("RecordingFailed", {
  reason: Schema.String
}) {}

/**
 * The microphone permission isn't granted. Ask with `RequestMicrophone`; when
 * `canAskAgain` is false, only Settings can grant it.
 */
export class MicrophoneNotGranted extends Schema.TaggedError<MicrophoneNotGranted>()("MicrophoneNotGranted", {
  response: PermissionResponse
}) {}

/** The system couldn't report or request the microphone permission. */
export class MicrophonePermissionFailed
  extends Schema.TaggedError<MicrophonePermissionFailed>()("MicrophonePermissionFailed", {
    reason: Schema.String
  })
{}

/** The tone couldn't be synthesized. */
export class ToneFailed extends Schema.TaggedError<ToneFailed>()("ToneFailed", {
  reason: Schema.String
}) {}

export const StartRecordingError = Schema.Union([RecordingFailed, MicrophoneNotGranted])
export type StartRecordingError = typeof StartRecordingError.Type

/**
 * The error's first line. iOS's errors are whole `NSError` descriptions
 * (`Error Domain=NSURLErrorDomain Code=-1004 "Could not connect to the
 * server." UserInfo={...}`), so keep the domain, code and description and drop
 * the `UserInfo` dump.
 */
const reasonOf = (error: unknown): string => {
  const message = (error instanceof Error ? error.message : String(error)).split("\n")[0]!
  const userInfo = message.indexOf(" UserInfo=")
  const trimmed = userInfo === -1 ? message : message.slice(0, userInfo)
  return trimmed.length > 200 ? `${trimmed.slice(0, 199)}…` : trimmed
}

// The shared context

let context: AudioContext | undefined
const getContext = () => (context ??= new AudioContext())

/** Resumes the context if the system or an interruption suspended it. */
const running = async (): Promise<AudioContext> => {
  const ctx = getContext()
  if (ctx.state === "suspended") await ctx.resume()
  return ctx
}

// Audio session

let currentMode: Required<AudioMode> = {
  playsInSilentMode: true,
  interruptionMode: "mixWithOthers",
  allowsRecording: false
}

const iosOptions = (mode: Required<AudioMode>): Array<IOSOption> => {
  const mixing: Array<IOSOption> = mode.interruptionMode === "mixWithOthers"
    ? ["mixWithOthers"]
    : mode.interruptionMode === "duckOthers"
    ? ["duckOthers"]
    : []
  return mode.allowsRecording ? [...mixing, "defaultToSpeaker", "allowBluetoothA2DP"] : mixing
}

const applyMode = (mode: Required<AudioMode>) =>
  AudioManager.setSystemOptions({
    ios: {
      category: mode.allowsRecording ? "playAndRecord" : mode.playsInSilentMode ? "playback" : "ambient",
      mode: "default",
      options: iosOptions(mode)
    }
  })

/** Configures the audio session: silent mode, mixing, and whether recording is allowed. */
export const setAudioMode = (mode: AudioMode): Effect.Effect<void, AudioModeFailed> =>
  Effect.try({
    try: () => {
      const next: Required<AudioMode> = {
        playsInSilentMode: mode.playsInSilentMode ?? currentMode.playsInSilentMode,
        interruptionMode: mode.interruptionMode ?? currentMode.interruptionMode,
        allowsRecording: mode.allowsRecording ?? currentMode.allowsRecording
      }
      applyMode(next)
      currentMode = next
    },
    catch: (error) => new AudioModeFailed({ reason: reasonOf(error) })
  })

// Microphone permission

const toPermission = (status: NativePermissionStatus): PermissionResponse => {
  const mapped = status === "Granted" ? "granted" : status === "Denied" ? "denied" : "undetermined"
  return {
    status: mapped,
    granted: mapped === "granted",
    // iOS never prompts twice. Android can, but doesn't say when it stops.
    canAskAgain: mapped !== "denied" || Platform.OS !== "ios"
  }
}

const permissionCall = (run: () => Promise<NativePermissionStatus>) =>
  Effect.tryPromise({
    try: run,
    catch: (error) => new MicrophonePermissionFailed({ reason: reasonOf(error) })
  }).pipe(Effect.map(toPermission))

/** The microphone permission, without prompting. */
export const getMicrophonePermission: Effect.Effect<PermissionResponse, MicrophonePermissionFailed> = permissionCall(
  () => AudioManager.checkRecordingPermissions()
)

/** Prompts for the microphone when it can, and succeeds with the answer. */
export const requestMicrophonePermission: Effect.Effect<PermissionResponse, MicrophonePermissionFailed> =
  permissionCall(() => AudioManager.requestRecordingPermissions())

// Players

interface PlayerEntry {
  readonly id: string
  readonly gain: GainNode
  /** Bumped by each `load`, so a slow decode can't overwrite a newer one. */
  generation: number
  buffer: AudioBuffer | null
  loading: boolean
  error: string | undefined
  source: AudioBufferSourceNode | null
  /** Position when not playing, and the position the current node started from. */
  offset: number
  /** The context time the current node started (or was last rebased). */
  startedAt: number
  loop: boolean
  rate: number
  volume: number
  updateIntervalMs: number
  timer: ReturnType<typeof setInterval> | undefined
}

const players = new Map<string, PlayerEntry>()
const playerListeners = new Map<string, Set<(status: PlayerStatus) => void>>()

const positionOf = (entry: PlayerEntry): number => {
  const duration = entry.buffer?.duration ?? 0
  if (entry.source === null || duration === 0) return entry.offset
  const position = entry.offset + (getContext().currentTime - entry.startedAt) * entry.rate
  return entry.loop ? position % duration : Math.min(position, duration)
}

const statusOf = (entry: PlayerEntry, didJustFinish = false): PlayerStatus => ({
  id: entry.id,
  isLoaded: entry.buffer !== null,
  playing: entry.source !== null,
  isBuffering: entry.loading,
  currentTime: positionOf(entry),
  duration: entry.buffer?.duration ?? 0,
  volume: entry.volume,
  loop: entry.loop,
  playbackRate: entry.rate,
  didJustFinish,
  ...(entry.error === undefined ? {} : { error: entry.error })
})

const emit = (entry: PlayerEntry, didJustFinish = false) => {
  const listeners = playerListeners.get(entry.id)
  if (listeners === undefined || listeners.size === 0) return
  const status = statusOf(entry, didJustFinish)
  listeners.forEach((listener) => listener(status))
}

const stopTicking = (entry: PlayerEntry) => {
  if (entry.timer !== undefined) clearInterval(entry.timer)
  entry.timer = undefined
}

/** Stops the current node, keeping the position it reached. */
const stopSource = (entry: PlayerEntry) => {
  const source = entry.source
  if (source === null) return
  entry.offset = positionOf(entry)
  // Cleared first, so its `ended` event reads as a stop rather than the end.
  entry.source = null
  source.onended = null
  source.onloopended = null
  source.stop()
  source.disconnect()
  stopTicking(entry)
}

/** Starts a node at `entry.offset`. */
const startSource = (ctx: AudioContext, entry: PlayerEntry, buffer: AudioBuffer) => {
  if (entry.offset >= buffer.duration) entry.offset = 0
  const source = ctx.createBufferSource({ pitchCorrection: true })
  source.buffer = buffer
  source.loop = entry.loop
  source.playbackRate.value = entry.rate
  source.connect(entry.gain)
  source.onended = () => {
    if (entry.source !== source) return
    entry.source = null
    entry.offset = 0
    source.disconnect()
    stopTicking(entry)
    emit(entry, true)
  }
  source.onloopended = () => emit(entry, true)
  entry.source = source
  entry.startedAt = ctx.currentTime
  source.start(0, entry.offset)
  entry.timer = setInterval(() => emit(entry), entry.updateIntervalMs)
}

/** Moves the reference point to now, before the rate or loop changes how time advances. */
const rebase = (entry: PlayerEntry) => {
  if (entry.source === null) return
  entry.offset = positionOf(entry)
  entry.startedAt = getContext().currentTime
}

const findPlayer = (id: string): Effect.Effect<PlayerEntry, PlayerFailed> => {
  const entry = players.get(id)
  return entry === undefined
    ? Effect.fail(new PlayerFailed({ id, reason: `No player is loaded with id "${id}".` }))
    : Effect.succeed(entry)
}

const loadedPlayer = (id: string) =>
  findPlayer(id).pipe(Effect.flatMap((entry) =>
    entry.buffer === null
      ? Effect.fail(new PlayerFailed({ id, reason: entry.loading ? "Still loading." : "Not loaded." }))
      : Effect.succeed({ entry, buffer: entry.buffer })
  ))

const playerTry = <A>(id: string, run: () => A | Promise<A>): Effect.Effect<A, PlayerFailed> =>
  Effect.tryPromise({
    try: async () => run(),
    catch: (error) => new PlayerFailed({ id, reason: reasonOf(error) })
  })

const supportedScheme = /^(https?|file):\/\//

/**
 * Opens `uri` (`https://`, `http://` or `file://`) in the player `id`,
 * replacing what it had, and succeeds with its status once it's decoded. The
 * whole file is downloaded and decoded to PCM first, so long files take a
 * moment and the memory of their samples. Its status is reported every
 * `updateIntervalMs` (default 500) while it plays.
 */
export const load = (
  id: string,
  uri: string,
  options: { readonly updateIntervalMs?: number | undefined } = {}
): Effect.Effect<PlayerStatus, PlayerFailed> =>
  Effect.suspend(() => {
    if (!supportedScheme.test(uri)) {
      return Effect.fail(new PlayerFailed({ id, reason: `Unsupported URI scheme: ${uri.split(":")[0]}` }))
    }
    return playerTry(id, async () => {
      const ctx = getContext()
      const previous = players.get(id)
      if (previous !== undefined) stopSource(previous)
      const entry: PlayerEntry = previous ?? {
        id,
        gain: ctx.createGain(),
        generation: 0,
        buffer: null,
        loading: false,
        error: undefined,
        source: null,
        offset: 0,
        startedAt: 0,
        loop: false,
        rate: 1,
        volume: 1,
        updateIntervalMs: 500,
        timer: undefined
      }
      if (previous === undefined) {
        entry.gain.connect(ctx.destination)
        players.set(id, entry)
      }
      const generation = ++entry.generation
      entry.buffer = null
      entry.loading = true
      entry.error = undefined
      entry.offset = 0
      entry.updateIntervalMs = Math.max(50, options.updateIntervalMs ?? 500)
      emit(entry)
      try {
        const buffer = await ctx.decodeAudioData(uri)
        if (entry.generation !== generation) throw new Error("Replaced by a newer load.")
        entry.buffer = buffer
        entry.loading = false
        emit(entry)
        return statusOf(entry)
      } catch (error) {
        if (entry.generation === generation) {
          entry.loading = false
          entry.error = reasonOf(error)
          emit(entry)
        }
        throw error
      }
    })
  })

/** Plays from the current time, or from the start when it had finished. */
export const play = (id: string): Effect.Effect<void, PlayerFailed> =>
  loadedPlayer(id).pipe(Effect.flatMap(({ buffer, entry }) =>
    playerTry(id, async () => {
      if (entry.source !== null) return
      const ctx = await running()
      startSource(ctx, entry, buffer)
      emit(entry)
    })
  ))

export const pause = (id: string): Effect.Effect<void, PlayerFailed> =>
  findPlayer(id).pipe(Effect.flatMap((entry) =>
    playerTry(id, () => {
      stopSource(entry)
      emit(entry)
    })
  ))

export const seekTo = (id: string, seconds: number): Effect.Effect<void, PlayerFailed> =>
  loadedPlayer(id).pipe(Effect.flatMap(({ buffer, entry }) =>
    seconds < 0 || seconds > buffer.duration
      ? Effect.fail(new PlayerFailed({ id, reason: `${seconds} s is outside 0 to ${buffer.duration.toFixed(1)} s.` }))
      : playerTry(id, async () => {
        const wasPlaying = entry.source !== null
        stopSource(entry)
        entry.offset = seconds
        if (wasPlaying) startSource(await running(), entry, buffer)
        emit(entry)
      })
  ))

/** From 0 to 1. */
export const setVolume = (id: string, volume: number): Effect.Effect<void, PlayerFailed> =>
  findPlayer(id).pipe(Effect.flatMap((entry) =>
    volume < 0 || volume > 1
      ? Effect.fail(new PlayerFailed({ id, reason: `Volume ${volume} is outside 0 to 1.` }))
      : playerTry(id, () => {
        entry.volume = volume
        entry.gain.gain.value = volume
        emit(entry)
      })
  ))

export const setLoop = (id: string, loop: boolean): Effect.Effect<void, PlayerFailed> =>
  findPlayer(id).pipe(Effect.flatMap((entry) =>
    playerTry(id, () => {
      rebase(entry)
      entry.loop = loop
      if (entry.source !== null) entry.source.loop = loop
      emit(entry)
    })
  ))

/** From 0.5 to 2, pitch corrected. */
export const setPlaybackRate = (id: string, rate: number): Effect.Effect<void, PlayerFailed> =>
  findPlayer(id).pipe(Effect.flatMap((entry) =>
    rate < 0.5 || rate > 2
      ? Effect.fail(new PlayerFailed({ id, reason: `Rate ${rate} is outside 0.5 to 2.` }))
      : playerTry(id, () => {
        rebase(entry)
        entry.rate = rate
        if (entry.source !== null) entry.source.playbackRate.value = rate
        emit(entry)
      })
  ))

/** Stops and frees the player. Never fails: an unknown id has nothing to free. */
export const release = (id: string): Effect.Effect<void> =>
  Effect.sync(() => {
    const entry = players.get(id)
    if (entry === undefined) return
    try {
      entry.generation++
      stopSource(entry)
      entry.gain.disconnect()
    } catch {
      // Already gone.
    }
    players.delete(id)
  })

export const getStatus = (id: string): Effect.Effect<PlayerStatus, PlayerFailed> =>
  findPlayer(id).pipe(Effect.map((entry) => statusOf(entry)))

// Recorder

let recorder: AudioRecorder | undefined
const getRecorder = () => (recorder ??= new AudioRecorder())

let meteringEnabled = false
let lastMetering: number | undefined
let lastRecording: Recording | undefined
const recorderListeners = new Set<() => void>()
const notifyRecorder = () => recorderListeners.forEach((listener) => listener())

const recorderStatus = (): RecorderStatus => {
  const rec = getRecorder()
  const isRecording = rec.isRecording() && !rec.isPaused()
  const isPaused = rec.isPaused()
  const active = rec.isRecording() || isPaused
  return {
    isRecording,
    isPaused,
    durationMillis: active ? Math.round(rec.getCurrentDuration() * 1000) : lastRecording?.durationMillis ?? 0,
    ...(isRecording && meteringEnabled && lastMetering !== undefined ? { metering: lastMetering } : {}),
    ...(lastRecording === undefined ? {} : { url: lastRecording.uri })
  }
}

const recorderCall = <A>(run: (rec: AudioRecorder) => A | Promise<A>): Effect.Effect<A, RecordingFailed> =>
  Effect.tryPromise({
    try: async () => run(getRecorder()),
    catch: (error) => new RecordingFailed({ reason: reasonOf(error) })
  }).pipe(Effect.ensuring(Effect.sync(notifyRecorder)))

/** dBFS of a buffer's RMS, floored at -160. */
const levelOf = (samples: Float32Array): number => {
  let sum = 0
  for (let i = 0; i < samples.length; i++) sum += samples[i]! * samples[i]!
  const rms = Math.sqrt(sum / Math.max(1, samples.length))
  return rms <= 0 ? -160 : Math.max(-160, 20 * Math.log10(rms))
}

/**
 * Starts recording to a new `.m4a` in the cache directory. Fails with
 * `MicrophoneNotGranted` unless the microphone permission is granted (this
 * doesn't prompt), and with `RecordingFailed` when the audio mode doesn't
 * allow recording or one is already running.
 */
export const startRecording = (
  options: { readonly quality?: RecordingQuality | undefined; readonly isMeteringEnabled?: boolean | undefined } = {}
): Effect.Effect<void, StartRecordingError> =>
  getMicrophonePermission.pipe(
    Effect.mapError(({ reason }) => new RecordingFailed({ reason })),
    Effect.flatMap((response): Effect.Effect<void, StartRecordingError> => {
      if (!response.granted) return Effect.fail(new MicrophoneNotGranted({ response }))
      if (!currentMode.allowsRecording) {
        return Effect.fail(new RecordingFailed({ reason: "The audio mode doesn't allow recording." }))
      }
      return recorderCall(async (rec) => {
        if (rec.isRecording() || rec.isPaused()) throw new Error("A recording is already running.")
        rec.enableFileOutput({
          format: FileFormat.M4A,
          preset: options.quality === "low" ? FilePreset.Low : FilePreset.High,
          directory: FileDirectory.Cache,
          channelCount: 1
        })
        meteringEnabled = options.isMeteringEnabled ?? false
        lastMetering = undefined
        rec.clearOnAudioReady()
        if (meteringEnabled) {
          rec.onAudioReady({ sampleRate: 16000, bufferLength: 1600, channelCount: 1 }, ({ buffer }) => {
            lastMetering = levelOf(buffer.getChannelData(0))
          })
        }
        await rec.start()
      })
    })
  )

export const pauseRecording: Effect.Effect<void, RecordingFailed> = recorderCall(async (rec) => {
  if (!rec.isRecording()) throw new Error("Nothing is recording.")
  await rec.pause()
})

export const resumeRecording: Effect.Effect<void, RecordingFailed> = recorderCall(async (rec) => {
  if (!rec.isPaused()) throw new Error("No recording is paused.")
  await rec.resume()
})

const fileUri = (path: string) => (path.startsWith("file://") ? path : `file://${path}`)

/** Finishes the file and succeeds with its URI and length. */
export const stopRecording: Effect.Effect<Recording, RecordingFailed> = recorderCall(async (rec) => {
  if (!rec.isRecording() && !rec.isPaused()) throw new Error("Nothing is recording.")
  const info = await rec.stop()
  rec.clearOnAudioReady()
  const path = info.paths[0]
  if (path === undefined) throw new Error("Nothing was captured.")
  lastRecording = { uri: fileUri(path), durationMillis: Math.round(info.duration * 1000) }
  return lastRecording
})

export const getRecorderStatus: Effect.Effect<RecorderStatus> = Effect.sync(recorderStatus)

// Synthesis

/**
 * Plays a tone of `frequency` Hz for `durationMs`, through a short attack and
 * release envelope so it doesn't click, and succeeds once it's scheduled.
 */
export const playTone = (
  options: { readonly frequency: number; readonly durationMs: number; readonly type?: OscillatorType | undefined }
): Effect.Effect<void, ToneFailed> =>
  Effect.tryPromise({
    try: async () => {
      const ctx = await running()
      const now = ctx.currentTime
      const end = now + options.durationMs / 1000
      const oscillator = ctx.createOscillator()
      const envelope = ctx.createGain()
      oscillator.type = options.type ?? "sine"
      oscillator.frequency.value = options.frequency
      envelope.gain.setValueAtTime(0, now)
      envelope.gain.linearRampToValueAtTime(0.4, now + 0.02)
      envelope.gain.setValueAtTime(0.4, Math.max(now + 0.02, end - 0.05))
      envelope.gain.linearRampToValueAtTime(0, end)
      oscillator.connect(envelope)
      envelope.connect(ctx.destination)
      oscillator.onended = () => {
        oscillator.disconnect()
        envelope.disconnect()
      }
      oscillator.start(now)
      oscillator.stop(end)
    },
    catch: (error) => new ToneFailed({ reason: reasonOf(error) })
  })

// Commands

/** Configures the audio session. */
export class SetAudioMode extends Command.Service<SetAudioMode>()("effect-ui-nitro/Audio/SetAudioMode", {
  args: AudioMode.fields,
  success: Schema.Void,
  error: AudioModeFailed
}) {
  static readonly layer = this.toLayer((mode) => setAudioMode(mode))
}

/** The microphone permission, without prompting. */
export class GetMicrophonePermission
  extends Command.Service<GetMicrophonePermission>()("effect-ui-nitro/Audio/GetMicrophonePermission", {
    success: PermissionResponse,
    error: MicrophonePermissionFailed
  })
{
  static readonly layer = this.toLayer(() => getMicrophonePermission)
}

/** Prompts for the microphone when it can. */
export class RequestMicrophonePermission
  extends Command.Service<RequestMicrophonePermission>()("effect-ui-nitro/Audio/RequestMicrophonePermission", {
    success: PermissionResponse,
    error: MicrophonePermissionFailed
  })
{
  static readonly layer = this.toLayer(() => requestMicrophonePermission)
}

/** Opens a source in the player `id`, and succeeds once it's decoded. */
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

/** Starts recording. Ask for the microphone with `RequestMicrophonePermission` first. */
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

/** Plays a short synthesized tone. */
export class PlayTone extends Command.Service<PlayTone>()("effect-ui-nitro/Audio/PlayTone", {
  args: { frequency: Schema.Number, durationMs: Schema.Number, type: Schema.optional(OscillatorType) },
  success: Schema.Void,
  error: ToneFailed
}) {
  static readonly layer = this.toLayer((options) => playTone(options))
}

/** Every audio Command. */
export type Services =
  | SetAudioMode
  | GetMicrophonePermission
  | RequestMicrophonePermission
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
  | PlayTone

/** The live audio Commands, on nitro-audio-api. */
export const layer = Layer.mergeAll(
  SetAudioMode.layer,
  GetMicrophonePermission.layer,
  RequestMicrophonePermission.layer,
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
  StopRecording.layer,
  PlayTone.layer
)

// Subscriptions

const listen = <A, Msg>(
  key: string,
  add: (onStatus: (status: A) => void) => () => void,
  toMessage: (status: A) => Msg
): Subscription.Subscription<Msg> =>
  Subscription.make(
    key,
    Stream.callback<A>(
      (queue) =>
        Effect.acquireRelease(
          Effect.sync(() => add((status) => Queue.offerUnsafe(queue, status))),
          (remove) => Effect.sync(remove)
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
    (onStatus) => {
      const listeners = playerListeners.get(id) ?? new Set()
      playerListeners.set(id, listeners)
      listeners.add(onStatus)
      return () => listeners.delete(onStatus)
    },
    handler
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
  const intervalMs = Math.max(50, options.intervalMs ?? 250)
  return listen<RecorderStatus, Msg>(
    `effect-ui-nitro/audio/recorder/${intervalMs}`,
    (onStatus) => {
      const send = () => onStatus(recorderStatus())
      const timer = setInterval(() => {
        if (getRecorder().isRecording()) send()
      }, intervalMs)
      recorderListeners.add(send)
      return () => {
        clearInterval(timer)
        recorderListeners.delete(send)
      }
    },
    options.onStatus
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
