package com.margelo.nitro.app.video

import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.AspectRatioFrameLayout
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.invoke
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

/**
 * A video player, on Media3 ExoPlayer. The player exists while the view is
 * in a window, so it stops when its screen is covered or closed and is
 * released on unmount.
 */
@OptIn(UnstableApi::class)
class HybridVideoView
private constructor(
  private val container: VideoContainer,
  override val nativeState: ViewState,
) : HybridVideoViewSpec(), NativeView, ViewOperations by nativeState {
  private val playback = VideoPlayback(container.playerView).apply {
    onStatusChange = { status -> this@HybridVideoView.onStatusChange?.invoke(status) }
    onError = { message -> this@HybridVideoView.onError?.invoke(message) }
    onPlayingChange = { isPlaying -> this@HybridVideoView.onPlayingChange?.invoke(isPlaying) }
    onTimeUpdate = { update -> this@HybridVideoView.onTimeUpdate?.invoke(update) }
    onPlayToEnd = { this@HybridVideoView.onPlayToEnd?.invoke() }
  }

  override var source: String?
    get() = playback.source
    set(value) {
      playback.source = value
    }

  override var playing: Boolean
    get() = playback.playing
    set(value) {
      playback.playing = value
    }

  override var muted: Boolean
    get() = playback.muted
    set(value) {
      playback.muted = value
    }

  override var loop: Boolean
    get() = playback.loop
    set(value) {
      playback.loop = value
    }

  override var nativeControls: Boolean
    get() = container.playerView.useController
    set(value) {
      container.playerView.useController = value
    }

  override var contentFit: VideoContentFit = VideoContentFit.CONTAIN
    set(value) {
      field = value
      container.playerView.resizeMode = when (value) {
        VideoContentFit.CONTAIN -> AspectRatioFrameLayout.RESIZE_MODE_FIT
        VideoContentFit.COVER -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
        VideoContentFit.FILL -> AspectRatioFrameLayout.RESIZE_MODE_FILL
      }
    }

  override var timeUpdateInterval: Double
    get() = playback.timeUpdateInterval
    set(value) {
      playback.timeUpdateInterval = value
    }

  override var onStatusChange: Callback<(status: VideoStatus) -> Unit>? = null
  override var onError: Callback<(message: String) -> Unit>? = null
  override var onPlayingChange: Callback<(isPlaying: Boolean) -> Unit>? = null
  override var onTimeUpdate: Callback<(update: VideoTimeUpdate) -> Unit>? = null
  override var onPlayToEnd: Callback<() -> Unit>? = null

  private val mainHandler = Handler(Looper.getMainLooper())

  init {
    nativeState.bind(this)
    container.onWindowChange = { inWindow ->
      if (inWindow) {
        playback.start()
      } else {
        // Moving between parents passes through no window; release only if it stays out.
        // Not View.post: a detached view holds its posts until it's attached again.
        mainHandler.post { if (!container.isAttachedToWindow) playback.stop() }
      }
    }
  }

  override fun seekTo(seconds: Double): Promise<Double> {
    val promise = Promise<Double>()
    playback.seek(seconds, promise::resolve, promise::reject)
    return promise
  }

  companion object : HybridVideoViewSpec.Companion {
    override fun constructor(): HybridVideoView {
      val container = VideoContainer(AndroidHost.context)
      return HybridVideoView(container, ViewState(container))
    }
  }
}
