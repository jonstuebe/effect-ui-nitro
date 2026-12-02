package com.margelo.nitro.app.svg

import android.os.Handler
import android.os.Looper
import com.caverock.androidsvg.SVG
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.invoke
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState
import java.util.concurrent.Future

/**
 * An SVG document drawn as vectors. Markup parses on the main thread as
 * it's set (it's an icon or a small chart); a URI is read and parsed off it.
 */
class HybridSvgView
private constructor(
  private val container: SvgContainer,
  override val nativeState: ViewState,
) : HybridSvgViewSpec(), NativeView, ViewOperations by nativeState {
  private val mainHandler = Handler(Looper.getMainLooper())

  // Each source change bumps it, so a slow load of an old URI is dropped.
  private var generation = 0
  private var task: Future<*>? = null

  override var xml: String? = null
    set(value) {
      if (value == field) return
      field = value
      reload()
    }

  override var uri: String? = null
    set(value) {
      if (value == field) return
      field = value
      reload()
    }

  override var tintColor: Double? = null
    set(value) {
      field = value
      container.canvas.tint = value?.let(ViewState::colorToArgb)
    }

  override var contentFit: SvgContentFit = SvgContentFit.CONTAIN
    set(value) {
      field = value
      container.canvas.fit = value
    }

  override var onLoad: Callback<(size: SvgSize) -> Unit>? = null
  override var onError: Callback<(error: SvgError) -> Unit>? = null

  init {
    nativeState.bind(this)
  }

  private fun reload() {
    val current = ++generation
    task?.cancel(true)
    task = null
    container.canvas.svg = null
    val xml = xml
    if (xml != null) return finish(runCatching { SvgSource.parse(xml) }, current)
    val uri = uri ?: return
    task = SvgSource.load(uri) { result -> mainHandler.post { finish(result, current) } }
  }

  private fun finish(result: Result<SVG>, current: Int) {
    if (current != generation) return
    task = null
    // Events go out after this prop update returns, never inside it.
    result.fold(
      onSuccess = { svg ->
        container.canvas.svg = svg
        val (width, height) = SvgCanvas.size(svg)
        val size = SvgSize(width.toDouble(), height.toDouble())
        mainHandler.post { if (current == generation) onLoad?.invoke(size) }
      },
      onFailure = { failure ->
        val error = (failure as? SvgFailure)?.error
          ?: SvgError(SvgErrorKind.LOADFAILED, failure.message ?: failure.toString(), null)
        mainHandler.post { if (current == generation) onError?.invoke(error) }
      }
    )
  }

  companion object : HybridSvgViewSpec.Companion {
    override fun constructor(): HybridSvgView {
      val container = SvgContainer(AndroidHost.context)
      return HybridSvgView(container, ViewState(container))
    }
  }
}
