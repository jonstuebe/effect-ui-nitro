package com.margelo.nitro.app.audio

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.core.resolved
import com.margelo.nitro.renderer.AndroidHost
import java.io.File
import java.util.UUID

/**
 * Playback, recording and audio focus: a port of expo-audio's Android
 * module. Players are Media3 `ExoPlayer`s keyed by the app's ids, the
 * recorder is a `MediaRecorder`. Calls arrive on the main Looper, where
 * listeners are called too.
 *
 * The interruption mode maps to audio focus: `doNotMix` lets ExoPlayer take
 * focus (other apps pause), `duckOthers` asks for transient focus that lets
 * them duck while a player plays, `mixWithOthers` asks for none.
 * `playsInSilentMode` has no Android counterpart: media isn't muted by the
 * ringer.
 */
class HybridAudio : HybridAudioSpec() {
  private var interruptionMode = InterruptionMode.MIXWITHOTHERS
  private var allowsRecording = false
  private val players = mutableMapOf<String, AudioPlayerEntry>()
  private val playerListeners = mutableMapOf<String, MutableMap<UUID, Callback<(status: PlayerStatus) -> Unit>>>()
  private var duckingRequest: AudioFocusRequest? = null

  private var recording: AudioRecorderSession? = null
  private var lastRecording: Recording? = null
  private val recorderListeners = mutableMapOf<UUID, Runnable>()
  private val recorderCallbacks = mutableMapOf<UUID, Callback<(status: RecorderStatus) -> Unit>>()
  private val handler = Handler(Looper.getMainLooper())

  // Read lazily: AndroidHost.context throws until the Activity attaches.
  private val context: Context get() = AndroidHost.context.applicationContext
  private val audioManager: AudioManager get() = context.getSystemService(AudioManager::class.java)

  // Audio session

  override fun setAudioMode(mode: AudioMode): Promise<Unit> {
    mode.interruptionMode?.let { interruptionMode = it }
    mode.allowsRecording?.let { allowsRecording = it }
    players.values.forEach { it.setHandlesAudioFocus(interruptionMode == InterruptionMode.DONOTMIX) }
    updateDucking()
    // As expo-audio does: a recording can't outlive the mode that allowed it.
    if (!allowsRecording) abandonRecording()
    return Promise.resolved()
  }

  /** Holds transient, may-duck focus while any player plays in `duckOthers`. */
  private fun updateDucking() {
    val wantsDucking = interruptionMode == InterruptionMode.DUCKOTHERS && players.values.any { it.isPlaying }
    val current = duckingRequest
    if (wantsDucking && current == null) {
      val attributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
        .build()
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        .setAudioAttributes(attributes)
        .build()
      audioManager.requestAudioFocus(request)
      duckingRequest = request
    } else if (!wantsDucking && current != null) {
      audioManager.abandonAudioFocusRequest(current)
      duckingRequest = null
    }
  }

  // Players

  override fun load(id: String, uri: String, updateIntervalMs: Double): Promise<PlayerStatus> {
    val source = try {
      audioSource(uri)
    } catch (error: IllegalArgumentException) {
      return Promise.rejected(error)
    }
    players.remove(id)?.release()
    val player = AudioPlayerEntry(
      id = id,
      context = context,
      uri = source,
      updateIntervalMs = updateIntervalMs,
      handlesAudioFocus = interruptionMode == InterruptionMode.DONOTMIX,
      onChange = ::emit,
      onPlayingChanged = ::updateDucking
    )
    players[id] = player
    val promise = Promise<PlayerStatus>()
    player.whenLoaded { result ->
      result.fold(promise::resolve) { promise.reject(it) }
    }
    return promise
  }

  override fun play(id: String) = player(id).play()

  override fun pause(id: String) = player(id).pause()

  override fun seekTo(id: String, seconds: Double): Promise<Unit> {
    require(seconds.isFinite()) { "Seek to a number of seconds, not $seconds." }
    player(id).seek(seconds)
    return Promise.resolved()
  }

  override fun setVolume(id: String, volume: Double) {
    require(volume in 0.0..1.0) { "Volume goes from 0 to 1, not $volume." }
    player(id).setVolume(volume)
  }

  override fun setLoop(id: String, loop: Boolean) = player(id).setLoop(loop)

  override fun setPlaybackRate(id: String, rate: Double) {
    require(rate in 0.5..2.0) { "The playback rate goes from 0.5 to 2, not $rate." }
    player(id).setRate(rate)
  }

  override fun release(id: String) {
    players.remove(id)?.release()
    updateDucking()
  }

  override fun getStatus(id: String): PlayerStatus = player(id).status()

  override fun addPlayerListener(id: String, onStatus: Callback<(status: PlayerStatus) -> Unit>): ListenerSubscription {
    val key = UUID.randomUUID()
    playerListeners.getOrPut(id) { mutableMapOf() }[key] = onStatus
    val remove: Callback<() -> Unit> = Callback.native {
      handler.post { playerListeners[id]?.remove(key) }
      Unit
    }
    return ListenerSubscription(remove)
  }

  private fun player(id: String): AudioPlayerEntry =
    players[id] ?: throw IllegalStateException("There's no player \"$id\". Load it first.")

  private fun emit(status: PlayerStatus) {
    if (!players.containsKey(status.id)) return
    playerListeners[status.id]?.values?.toList()?.forEach { it.callAndForget(status) }
  }

  /** A URI ExoPlayer can open: `https://`, `http://`, or a `file://` that exists. */
  private fun audioSource(uri: String): Uri {
    val parsed = Uri.parse(uri)
    return when (parsed.scheme?.lowercase()) {
      "https", "http" -> parsed
      "file" -> {
        require(File(parsed.path ?: "").exists()) { "There's no file at $uri." }
        parsed
      }
      null -> throw IllegalArgumentException("\"$uri\" isn't a URL. Give an https:// or file:// URI.")
      else -> throw IllegalArgumentException("${parsed.scheme}: URIs can't be played. Give an https:// or file:// URI.")
    }
  }

  // Recorder

  override fun startRecording(options: RecordingOptions): Promise<Unit> {
    if (recording != null) {
      return Promise.rejected(IllegalStateException("A recording is already running. Stop it first."))
    }
    if (!allowsRecording) {
      return Promise.rejected(
        IllegalStateException("Recording isn't allowed by the audio mode. Set allowsRecording: true first.")
      )
    }
    if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
      return Promise.rejected(IllegalStateException("The microphone permission isn't granted."))
    }
    val session = AudioRecorderSession(context, options)
    try {
      session.start()
    } catch (error: IllegalStateException) {
      return Promise.rejected(error)
    }
    session.onInterrupted = { if (recording === session) abandonRecording() }
    recording = session
    lastRecording = Recording(session.uri, 0.0)
    emitRecorderStatus()
    return Promise.resolved()
  }

  override fun pauseRecording() {
    val session = recording
    check(session != null && !session.isPaused) { "Nothing is recording." }
    session.pause()
    emitRecorderStatus()
  }

  override fun resumeRecording() {
    val session = recording
    check(session != null && session.isPaused) { "No recording is paused." }
    session.resume()
    emitRecorderStatus()
  }

  override fun stopRecording(): Promise<Recording> {
    val session = recording ?: return Promise.rejected(IllegalStateException("Nothing is recording."))
    recording = null
    return try {
      val finished = session.stop()
      lastRecording = finished
      Promise.resolved(finished)
    } catch (error: IllegalStateException) {
      lastRecording = null
      Promise.rejected(error)
    } finally {
      emitRecorderStatus()
    }
  }

  override fun getRecorderStatus(): RecorderStatus {
    val session = recording
    return RecorderStatus(
      isRecording = session != null && !session.isPaused,
      isPaused = session?.isPaused ?: false,
      durationMillis = session?.durationMillis ?: lastRecording?.durationMillis ?: 0.0,
      metering = session?.metering,
      url = session?.uri ?: lastRecording?.uri
    )
  }

  override fun addRecorderListener(intervalMs: Double, onStatus: Callback<(status: RecorderStatus) -> Unit>): ListenerSubscription {
    val key = UUID.randomUUID()
    val interval = maxOf(if (intervalMs.isFinite()) intervalMs else 0.0, 50.0).toLong()
    val tick = object : Runnable {
      override fun run() {
        if (recording != null) onStatus.callAndForget(getRecorderStatus())
        handler.postDelayed(this, interval)
      }
    }
    recorderListeners[key] = tick
    recorderCallbacks[key] = onStatus
    onStatus.callAndForget(getRecorderStatus())
    handler.postDelayed(tick, interval)
    val remove: Callback<() -> Unit> = Callback.native {
      handler.post {
        recorderListeners.remove(key)?.let(handler::removeCallbacks)
        recorderCallbacks.remove(key)
      }
      Unit
    }
    return ListenerSubscription(remove)
  }

  private fun emitRecorderStatus() {
    val status = getRecorderStatus()
    recorderCallbacks.values.toList().forEach { it.callAndForget(status) }
  }

  /** Ends a recording the system or the mode stopped, keeping what was written. */
  private fun abandonRecording() {
    val session = recording ?: return
    recording = null
    lastRecording = try {
      session.stop()
    } catch (_: IllegalStateException) {
      null
    }
    emitRecorderStatus()
  }

  override fun dispose() {
    players.values.forEach { it.release() }
    players.clear()
    recorderListeners.values.forEach(handler::removeCallbacks)
    recorderListeners.clear()
    super.dispose()
  }

  companion object : HybridAudioSpec.Companion {
    override fun constructor() = HybridAudio()
  }
}
