package com.margelo.nitro.app.video

import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView

/**
 * One view's ExoPlayer. The player exists while the view is in a window:
 * `start` opens the source, `stop` releases the player and remembers the
 * position, so coming back opens it again where it was. The props are kept
 * here and applied to each new player. Main Looper only, where ExoPlayer
 * was built.
 */
@OptIn(UnstableApi::class)
internal class VideoPlayback(private val playerView: PlayerView) {
  var onStatusChange: ((VideoStatus) -> Unit)? = null
  var onError: ((String) -> Unit)? = null
  var onPlayingChange: ((Boolean) -> Unit)? = null
  var onTimeUpdate: ((VideoTimeUpdate) -> Unit)? = null
  var onPlayToEnd: (() -> Unit)? = null

  var source: String? = null
    set(value) {
      if (field == value) return
      field = value
      resumeAtMs = 0
      if (active) open()
    }

  var playing = false
    set(value) {
      if (field == value) return
      field = value
      applyPlaying()
    }

  var muted = false
    set(value) {
      field = value
      player?.let(::applyAudio)
    }

  var loop = false
    set(value) {
      field = value
      player?.repeatMode = repeatMode()
    }

  var timeUpdateInterval = 1.0
    set(value) {
      if (field == value) return
      field = value
      scheduleTimeUpdates()
    }

  private val handler = Handler(Looper.getMainLooper())
  private var player: ExoPlayer? = null
  private var active = false
  private var resumeAtMs = 0L
  // null once an error is reported, so the next status is reported whatever it is.
  private var status: VideoStatus? = VideoStatus.IDLE
  private var failed = false
  private var isPlaying = false

  private val ticker = object : Runnable {
    override fun run() {
      reportTime()
      handler.postDelayed(this, (timeUpdateInterval * 1000).toLong().coerceAtLeast(16))
    }
  }

  private val listener = object : Player.Listener {
    override fun onPlaybackStateChanged(playbackState: Int) {
      if (playbackState == Player.STATE_ENDED) onPlayToEnd?.invoke()
      updateStatus()
      updatePlaying()
    }

    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
      updatePlaying()
    }

    override fun onPlayerError(error: PlaybackException) {
      fail(listOfNotNull(error.message, error.cause?.message).distinct().joinToString(": "))
    }

    override fun onPositionDiscontinuity(
      oldPosition: Player.PositionInfo,
      newPosition: Player.PositionInfo,
      reason: Int,
    ) {
      // Looping never ends: each pass back to the start is an automatic transition.
      if (reason == Player.DISCONTINUITY_REASON_AUTO_TRANSITION) onPlayToEnd?.invoke()
    }
  }

  fun start() {
    if (active) return
    active = true
    open()
  }

  fun stop() {
    if (!active) return
    active = false
    player?.let { resumeAtMs = it.currentPosition }
    release()
    reportStatus(VideoStatus.IDLE)
    reportPlaying(false)
  }

  /** Seeks to the closest frame and resolves with the time asked for. */
  fun seek(seconds: Double, resolve: (Double) -> Unit, reject: (Throwable) -> Unit) {
    val player = player
    if (player == null || failed || !player.isCurrentMediaItemSeekable) {
      return reject(IllegalStateException("The video hasn't loaded, so it can't seek."))
    }
    var target = ((if (seconds.isFinite()) seconds else 0.0) * 1000).toLong().coerceAtLeast(0)
    if (player.duration != C.TIME_UNSET) target = target.coerceAtMost(player.duration)
    // ExoPlayer applies the seek at once and reports its position from there.
    player.seekTo(target)
    resolve(target / 1000.0)
    reportTime()
  }

  private fun open() {
    release()
    val source = source ?: run {
      reportStatus(VideoStatus.IDLE)
      reportPlaying(false)
      return
    }
    val uri = Uri.parse(source)
    if (uri.scheme?.lowercase() !in listOf("https", "http", "file")) {
      return fail("\"$source\" isn't an http(s) or file URL.")
    }
    val player = ExoPlayer.Builder(playerView.context).build()
    player.addListener(listener)
    applyAudio(player)
    player.repeatMode = repeatMode()
    // HLS is picked by the .m3u8 extension, with media3-exoplayer-hls on the classpath.
    player.setMediaItem(MediaItem.fromUri(uri), resumeAtMs)
    player.playWhenReady = playing
    player.prepare()
    this.player = player
    playerView.player = player
    updateStatus()
    updatePlaying()
  }

  /** Drops the player, without reporting. */
  private fun release() {
    handler.removeCallbacks(ticker)
    failed = false
    val player = player ?: return
    player.removeListener(listener)
    playerView.player = null
    player.release()
    this.player = null
  }

  private fun applyPlaying() {
    val player = player ?: return
    if (failed) return
    // Playing again after the end starts over, as the platform players.
    if (playing && player.playbackState == Player.STATE_ENDED) player.seekTo(0)
    player.playWhenReady = playing
  }

  // A muted video doesn't take audio focus, so it doesn't pause other apps' audio.
  private fun applyAudio(player: ExoPlayer) {
    player.volume = if (muted) 0f else 1f
    val attributes = AudioAttributes.Builder()
      .setUsage(C.USAGE_MEDIA)
      .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
      .build()
    player.setAudioAttributes(attributes, !muted)
  }

  private fun repeatMode() = if (loop) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF

  private fun updateStatus() {
    val player = player ?: return
    if (failed) return
    val next = when (player.playbackState) {
      Player.STATE_BUFFERING -> VideoStatus.LOADING
      Player.STATE_READY, Player.STATE_ENDED -> VideoStatus.READYTOPLAY
      else -> VideoStatus.IDLE
    }
    val loaded = next == VideoStatus.READYTOPLAY && status != VideoStatus.READYTOPLAY
    reportStatus(next)
    // Report the duration as soon as it's known, even while paused.
    if (loaded) reportTime()
  }

  // playWhenReady is the intent: it stays up while buffering, and drops on pause and audio focus loss.
  private fun updatePlaying() {
    val player = player ?: return
    reportPlaying(!failed && player.playWhenReady && player.playbackState != Player.STATE_ENDED)
  }

  private fun fail(message: String) {
    failed = true
    player?.playWhenReady = false
    status = null
    reportPlaying(false)
    onError?.invoke(message)
  }

  private fun reportTime() {
    val player = player ?: return
    val duration = if (player.duration == C.TIME_UNSET) 0.0 else player.duration / 1000.0
    onTimeUpdate?.invoke(
      VideoTimeUpdate(player.currentPosition / 1000.0, duration, player.bufferedPosition / 1000.0)
    )
  }

  private fun reportStatus(next: VideoStatus) {
    if (next == status) return
    status = next
    onStatusChange?.invoke(next)
  }

  private fun reportPlaying(next: Boolean) {
    if (next == isPlaying) return
    isPlaying = next
    onPlayingChange?.invoke(next)
    scheduleTimeUpdates()
    // Where it stopped, so a paused model shows the right time.
    if (!next) reportTime()
  }

  // Ticks only while playing; a paused video's time doesn't move.
  private fun scheduleTimeUpdates() {
    handler.removeCallbacks(ticker)
    if (player != null && isPlaying && timeUpdateInterval > 0) {
      handler.postDelayed(ticker, (timeUpdateInterval * 1000).toLong().coerceAtLeast(16))
    }
  }
}
