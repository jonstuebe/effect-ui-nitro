package com.margelo.nitro.app.video

import android.content.Context
import android.graphics.Color
import android.view.LayoutInflater
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import com.margelo.nitro.renderer.NitroViewGroup
import com.margelo.nitroui.runtime.R

/**
 * The video view's native view: a Media3 `PlayerView` filling it, for the
 * picture and its controls, and word of when it enters or leaves a window,
 * so the player only exists while it can be seen. It clips to its rounded
 * outline whatever `overflow` says, as the iOS view clips to its bounds.
 */
@OptIn(UnstableApi::class)
internal class VideoContainer(context: Context) : NitroViewGroup(context) {
  // Inflated, since only XML can make PlayerView draw on a TextureView.
  val playerView = (LayoutInflater.from(context).inflate(R.layout.nitro_video_player_view, null) as PlayerView).apply {
    setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING)
    // Black behind letterboxing and before the first frame, as on iOS.
    setShutterBackgroundColor(Color.BLACK)
    setBackgroundColor(Color.BLACK)
  }

  var onWindowChange: ((Boolean) -> Unit)? = null

  init {
    addView(playerView)
    clipToOutline = true
  }

  // nitro-ui only clips with `overflow: hidden`, and sets this after each update.
  override fun setClipToOutline(clipToOutline: Boolean) {
    super.setClipToOutline(true)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    onWindowChange?.invoke(true)
  }

  override fun onDetachedFromWindow() {
    onWindowChange?.invoke(false)
    super.onDetachedFromWindow()
  }

  // The player view isn't a nitro-ui view, so it has no layout node: it fills this view.
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val width = MeasureSpec.getSize(widthMeasureSpec)
    val height = MeasureSpec.getSize(heightMeasureSpec)
    setMeasuredDimension(width, height)
    playerView.measure(
      MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
      MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY)
    )
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    playerView.layout(0, 0, r - l, b - t)
  }
}
