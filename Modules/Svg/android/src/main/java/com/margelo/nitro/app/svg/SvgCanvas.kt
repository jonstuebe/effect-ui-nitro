package com.margelo.nitro.app.svg

import android.content.Context
import android.graphics.Canvas
import android.graphics.PorterDuff
import android.graphics.RectF
import android.view.View
import com.caverock.androidsvg.PreserveAspectRatio
import com.caverock.androidsvg.RenderOptions
import com.caverock.androidsvg.SVG
import com.margelo.nitro.renderer.NitroViewGroup
import kotlin.math.max
import kotlin.math.min

/**
 * The SVG view's native view: a canvas filling it. A child rather than
 * drawing in the container, so nitro-ui's background and border stay
 * the container's.
 */
internal class SvgContainer(context: Context) : NitroViewGroup(context) {
  val canvas = SvgCanvas(context)

  init {
    addView(canvas)
  }

  // The canvas isn't a nitro-ui view, so it has no layout node: it fills this view.
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val width = MeasureSpec.getSize(widthMeasureSpec)
    val height = MeasureSpec.getSize(heightMeasureSpec)
    setMeasuredDimension(width, height)
    canvas.measure(
      MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
      MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY)
    )
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    canvas.layout(0, 0, r - l, b - t)
  }
}

/**
 * Draws an SVG with AndroidSVG in `onDraw`, so it is vectors at the
 * screen's density whatever the view's size: a new size redraws, never
 * scaling a cached bitmap.
 */
internal class SvgCanvas(context: Context) : View(context) {
  var svg: SVG? = null
    set(value) {
      field = value
      invalidate()
    }

  /** ARGB, or null for the SVG's own colours. */
  var tint: Int? = null
    set(value) {
      field = value
      invalidate()
    }

  var fit: SvgContentFit = SvgContentFit.CONTAIN
    set(value) {
      field = value
      invalidate()
    }

  override fun onDraw(canvas: Canvas) {
    val svg = svg ?: return
    val bounds = RectF(0f, 0f, width.toFloat(), height.toFloat())
    val target = target(size(svg), bounds, fit)
    if (target.width() <= 0f || target.height() <= 0f) return
    val options = RenderOptions.create()
      .viewPort(target.left, target.top, target.width(), target.height())
      // The target rect already holds the fit, so the drawing fills it exactly.
      .preserveAspectRatio(PreserveAspectRatio.STRETCH)
    val saved = canvas.save()
    // `cover` overflows the view; the background and corners stay the container's.
    canvas.clipRect(bounds)
    val tint = tint
    if (tint != null) {
      // Tint as a template image: the drawing's alpha, in one colour.
      val layer = canvas.saveLayer(bounds, null)
      svg.renderToCanvas(canvas, options)
      canvas.drawColor(tint, PorterDuff.Mode.SRC_IN)
      canvas.restoreToCount(layer)
    } else {
      svg.renderToCanvas(canvas, options)
    }
    canvas.restoreToCount(saved)
  }

  companion object {
    /** The drawing's own size: its `width`/`height`, else its `viewBox`. 0 when it has neither. */
    fun size(svg: SVG): Pair<Float, Float> {
      val box = svg.documentViewBox
      val width = svg.documentWidth.takeIf { it > 0f } ?: box?.width() ?: 0f
      val height = svg.documentHeight.takeIf { it > 0f } ?: box?.height() ?: 0f
      return width to height
    }

    /** Where a drawing of `size` goes in `bounds`, as `contentFit` says. */
    fun target(size: Pair<Float, Float>, bounds: RectF, fit: SvgContentFit): RectF {
      val (width, height) = size
      if (width <= 0f || height <= 0f || fit == SvgContentFit.FILL) return RectF(bounds)
      val scaleX = bounds.width() / width
      val scaleY = bounds.height() / height
      val scale = if (fit == SvgContentFit.CONTAIN) min(scaleX, scaleY) else max(scaleX, scaleY)
      val w = width * scale
      val h = height * scale
      return RectF(
        bounds.centerX() - w / 2, bounds.centerY() - h / 2,
        bounds.centerX() + w / 2, bounds.centerY() + h / 2
      )
    }
  }
}
