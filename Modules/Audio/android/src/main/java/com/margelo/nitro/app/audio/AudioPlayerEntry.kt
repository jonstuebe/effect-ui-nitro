package com.margelo.nitro.app.audio

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer

/**
 * One player: a Media3 `ExoPlayer` for its source, and the listener that
 * turns its state into `PlayerStatus`, as expo-audio's Android player does.
 * Lives on the main Looper.
 */
class AudioPlayerEntry(
  val id: String,
  context: Context,
  uri: Uri,
  updateIntervalMs: Double,
  handlesAudioFocus: Boolean,
  private val onChange: (PlayerStatus) -> Unit,
  private val onPlayingChanged: () -> Unit
) {
  private val player = ExoPlayer.Builder(context).build()
  private val handler = Handler(Looper.getMainLooper())
  private val intervalMs = maxOf(updateIntervalMs, 50.0).toLong()
  private var pendingLoad: ((Result<PlayerStatus>) -> Unit)? = null
  private var isLoaded = false
  private var loop = false
  private var rate = 1f
  private var error: String? = null

  // ExoPlayer has no periodic time callback: tick while playing.
  private val ticker = object : Runnable {
    override fun run() {
      emit()
      handler.postDelayed(this, intervalMs)
    }
  }

  private val listener = object : Player.Listener {
    override fun onPlaybackStateChanged(playbackState: Int) {
      when (playbackState) {
        Player.STATE_READY -> {
          isLoaded = true
          finishLoading(Result.success(status()))
        }
        Player.STATE_ENDED -> return emit(didJustFinish = true)
      }
      emit()
    }

    override fun onIsPlayingChanged(isPlaying: Boolean) {
      handler.removeCallbacks(ticker)
      if (isPlaying) handler.postDelayed(ticker, intervalMs)
      emit()
      onPlayingChanged()
    }

    override fun onPlayerError(playbackError: PlaybackException) {
      val reason = playbackError.cause?.message ?: playbackError.message ?: playbackError.errorCodeName
      error = if (isLoaded) "Playback stopped: $reason" else "The audio couldn't be opened: $reason"
      finishLoading(Result.failure(IllegalStateException(error)))
      emit()
    }

    // A looping player wraps round without ending: report each lap as a finish.
    override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) {
      if (reason == Player.DISCONTINUITY_REASON_AUTO_TRANSITION) emit(didJustFinish = true)
    }
  }

  init {
    setHandlesAudioFocus(handlesAudioFocus)
    player.addListener(listener)
    player.setMediaItem(MediaItem.fromUri(uri))
    player.prepare()
  }

  val isPlaying: Boolean get() = player.isPlaying

  /** Completes once the source is ready to play or has failed to open. */
  fun whenLoaded(completion: (Result<PlayerStatus>) -> Unit) {
    when {
      isLoaded -> completion(Result.success(status()))
      error != null -> completion(Result.failure(IllegalStateException(error)))
      else -> pendingLoad = completion
    }
  }

  fun play() {
    // A finished player starts again from the top; a failed one retries.
    if (player.playbackState == Player.STATE_ENDED) player.seekTo(0)
    if (player.playbackState == Player.STATE_IDLE) player.prepare()
    error = null
    player.play()
  }

  fun pause() = player.pause()

  fun seek(seconds: Double) {
    player.seekTo((maxOf(seconds, 0.0) * 1000).toLong())
    emit()
  }

  fun setVolume(volume: Double) {
    player.volume = volume.toFloat()
    emit()
  }

  fun setLoop(loop: Boolean) {
    this.loop = loop
    player.repeatMode = if (loop) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
    emit()
  }

  fun setRate(rate: Double) {
    this.rate = rate.toFloat()
    // Pitch stays at 1, so a faster rate doesn't raise the voice.
    player.playbackParameters = PlaybackParameters(this.rate)
    emit()
  }

  /** `doNotMix` lets ExoPlayer take audio focus, pausing other apps' audio. */
  fun setHandlesAudioFocus(handles: Boolean) {
    val attributes = AudioAttributes.Builder()
      .setUsage(C.USAGE_MEDIA)
      .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
      .build()
    player.setAudioAttributes(attributes, handles)
  }

  fun release() {
    handler.removeCallbacks(ticker)
    player.removeListener(listener)
    player.release()
    finishLoading(Result.failure(IllegalStateException("The player \"$id\" was released before it loaded.")))
  }

  fun status(didJustFinish: Boolean = false): PlayerStatus {
    val duration = player.duration
    return PlayerStatus(
      id = id,
      isLoaded = isLoaded,
      playing = player.isPlaying,
      isBuffering = player.playWhenReady && player.playbackState == Player.STATE_BUFFERING,
      currentTime = maxOf(player.currentPosition, 0L) / 1000.0,
      duration = if (duration == C.TIME_UNSET) 0.0 else duration / 1000.0,
      volume = player.volume.toDouble(),
      loop = loop,
      playbackRate = rate.toDouble(),
      didJustFinish = didJustFinish,
      error = error
    )
  }

  private fun emit(didJustFinish: Boolean = false) = onChange(status(didJustFinish))

  private fun finishLoading(result: Result<PlayerStatus>) {
    val completion = pendingLoad ?: return
    pendingLoad = null
    completion(result)
  }
}
