import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/Audio'

/**
 * How this app's audio mixes with other apps' audio, as in expo-audio.
 * `mixWithOthers` plays alongside it, `duckOthers` lowers it while this
 * app plays, `doNotMix` stops it.
 */
export type InterruptionMode = 'mixWithOthers' | 'doNotMix' | 'duckOthers'

/** The app's audio session. Each field left out keeps its current value. */
export interface AudioMode {
  /**
   * iOS: play even when the ring/silent switch is on silent. Off, the
   * session is `ambient` and silent mode mutes it. Android has no such
   * switch for media, so it's ignored there.
   */
  playsInSilentMode?: boolean
  interruptionMode?: InterruptionMode
  /** Whether recording may start. iOS switches the session to `playAndRecord`. */
  allowsRecording?: boolean
}

/** A player's state, as in expo-audio's `AudioStatus`. Times are in seconds. */
export interface PlayerStatus {
  id: string
  /** Ready to play: the source opened and its duration is known. */
  isLoaded: boolean
  /** Sound is coming out. */
  playing: boolean
  /** Asked to play, but waiting for data. */
  isBuffering: boolean
  currentTime: number
  /** 0 until it's known. */
  duration: number
  volume: number
  loop: boolean
  playbackRate: number
  /** True in the one status sent when playback reaches the end (each time round, when looping). */
  didJustFinish: boolean
  /** Why playback stopped, when it failed after loading. */
  error?: string
}

/**
 * `high`: AAC, 44.1 kHz, stereo, 128 kbps (expo-audio's `HIGH_QUALITY`).
 * `low`: AAC, 22.05 kHz, mono, 32 kbps, for speech.
 * Both write an `.m4a` file.
 */
export type RecordingQuality = 'high' | 'low'

export interface RecordingOptions {
  quality: RecordingQuality
  /** Report `metering` in the recorder's status. */
  isMeteringEnabled: boolean
}

/** The recorder's state, as in expo-audio's `RecorderState`. */
export interface RecorderStatus {
  isRecording: boolean
  isPaused: boolean
  /** Recorded so far, pauses excluded. Stays at the last recording's length after it stops. */
  durationMillis: number
  /** The input level in dBFS, -160 (silence) to 0, when metering is on and a recording runs. */
  metering?: number
  /** The `file://` URI being written, or the last one written. */
  url?: string
}

/** A finished recording. */
export interface Recording {
  /** A `file://` URI in the app's cache directory. */
  uri: string
  durationMillis: number
}

/** Returned by the `add…Listener` methods: owns one listener. */
export interface ListenerSubscription {
  /** Removes the listener, so it's no longer called. */
  remove: () => void
}

/**
 * Audio playback and recording: AVPlayer, AVAudioRecorder and
 * AVAudioSession on iOS; Media3 ExoPlayer, MediaRecorder and audio focus on
 * Android. nitro-ui 0.3.0 has no audio API. Modelled on `expo-audio`.
 *
 * Players are addressed by an id the app chooses, so several play at once.
 * There's one recorder. Calls run on the main thread, where the host makes
 * them, and listeners are called there.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridAudio' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridAudio' } })
export declare class Audio extends HybridObject {
  public constructor()

  /** Configures the audio session. Rejects when the system refuses the category. */
  setAudioMode(mode: AudioMode): Promise<void>

  /**
   * Opens `uri` (`https://`, `http://` or `file://`) in the player `id`,
   * replacing whatever it had, and resolves once it's ready to play.
   * Rejects when the URI isn't one of those, the file doesn't exist, or
   * the source can't be opened. Status listeners hear about it every
   * `updateIntervalMs` while it plays, and at each change.
   */
  load(id: string, uri: string, updateIntervalMs: number): Promise<PlayerStatus>
  /** Plays from the current time, or from the start when it had finished. Throws for an unknown id. */
  play(id: string): void
  pause(id: string): void
  /** Resolves once the player has moved to `seconds`. */
  seekTo(id: string, seconds: number): Promise<void>
  /** From 0 to 1. Throws outside that range. */
  setVolume(id: string, volume: number): void
  setLoop(id: string, loop: boolean): void
  /** From 0.5 to 2, pitch corrected. Throws outside that range. */
  setPlaybackRate(id: string, rate: number): void
  /** Stops and frees the player. Nothing happens for an unknown id. */
  release(id: string): void
  /** Throws for an unknown id. */
  getStatus(id: string): PlayerStatus
  /**
   * Calls `onStatus` with the player `id`'s status at each change and tick.
   * The id needn't be loaded yet: the listener hears it once it is.
   */
  addPlayerListener(id: string, onStatus: (status: PlayerStatus) => void): ListenerSubscription

  /**
   * Starts recording to a new file in the cache directory. Rejects when
   * the microphone permission isn't granted, recording isn't allowed by
   * the audio mode, or a recording is already running.
   */
  startRecording(options: RecordingOptions): Promise<void>
  /** Throws when nothing is recording. */
  pauseRecording(): void
  /** Throws when no recording is paused. */
  resumeRecording(): void
  /** Finishes the file. Rejects when nothing is recording, or nothing was captured. */
  stopRecording(): Promise<Recording>
  getRecorderStatus(): RecorderStatus
  /** Calls `onStatus` every `intervalMs` (at least 50), and at each start, pause, resume and stop. */
  addRecorderListener(intervalMs: number, onStatus: (status: RecorderStatus) => void): ListenerSubscription
}
