package com.margelo.nitro.app.camera

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.invoke
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

/**
 * A camera preview that takes pictures, on CameraX. The camera runs while
 * the view is in a window, so it stops when its screen is covered or closed.
 */
class HybridCameraView
private constructor(
  private val container: CameraContainer,
  override val nativeState: ViewState,
) : HybridCameraViewSpec(), NativeView, ViewOperations by nativeState {
  private val binding = CameraBinding(
    container.previewView,
    onReady = { onReady?.invoke() },
    onError = { error -> onError?.invoke(error) },
  )

  override var facing: CameraFacing
    get() = binding.facing
    set(value) {
      binding.facing = value
    }

  override var flash: CameraFlashMode
    get() = binding.flash
    set(value) {
      binding.flash = value
    }

  override var zoom: Double
    get() = binding.zoom
    set(value) {
      binding.zoom = value
    }

  override var onReady: Callback<() -> Unit>? = null
  override var onError: Callback<(error: CameraMountError) -> Unit>? = null

  init {
    nativeState.bind(this)
    container.onWindowChange = { inWindow -> if (inWindow) binding.start() else binding.stop() }
  }

  override fun takePicture(options: TakePictureOptions): Promise<CapturedPicture> {
    val promise = Promise<CapturedPicture>()
    binding.takePicture(options.quality, promise::resolve, promise::reject)
    return promise
  }

  companion object : HybridCameraViewSpec.Companion {
    override fun constructor(): HybridCameraView {
      val container = CameraContainer(AndroidHost.context)
      return HybridCameraView(container, ViewState(container))
    }
  }
}
