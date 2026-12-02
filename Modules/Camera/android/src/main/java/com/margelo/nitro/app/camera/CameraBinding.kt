package com.margelo.nitro.app.camera

import android.Manifest
import android.content.pm.PackageManager
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.CameraState
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Observer
import com.margelo.nitro.renderer.AndroidHost
import java.util.concurrent.Executors

/**
 * One camera view's CameraX use cases, bound to the Activity's lifecycle
 * while the view is in a window: CameraX itself closes the camera while the
 * app is in the background. Runs on the main Looper, where the view lives;
 * only encoding a picture leaves it.
 */
internal class CameraBinding(
  private val previewView: PreviewView,
  private val onReady: () -> Unit,
  private val onError: (CameraMountError) -> Unit,
) {
  private val mainExecutor get() = ContextCompat.getMainExecutor(previewView.context)
  private val preview = Preview.Builder().build()
  private val imageCapture = ImageCapture.Builder()
    .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
    .build()

  private var provider: ProcessCameraProvider? = null
  private var camera: Camera? = null
  private var active = false

  var facing = CameraFacing.BACK
    set(value) {
      if (field == value) return
      field = value
      if (active && provider != null) bind()
    }

  var zoom = 0.0
    set(value) {
      field = value
      camera?.cameraControl?.setLinearZoom(value.coerceIn(0.0, 1.0).toFloat())
    }

  var flash = CameraFlashMode.OFF
    set(value) {
      field = value
      imageCapture.flashMode = when (value) {
        CameraFlashMode.OFF -> ImageCapture.FLASH_MODE_OFF
        CameraFlashMode.ON -> ImageCapture.FLASH_MODE_ON
        CameraFlashMode.AUTO -> ImageCapture.FLASH_MODE_AUTO
      }
    }

  // A fresh preview stream says it's showing frames by going to STREAMING.
  private val streamObserver = Observer<PreviewView.StreamState> { state ->
    if (state == PreviewView.StreamState.STREAMING) onReady()
  }

  private val cameraStateObserver = Observer<CameraState> { state ->
    val error = state.error ?: return@Observer
    // Recoverable errors reopen by themselves; report the ones that don't.
    if (state.type == CameraState.Type.CLOSED || error.type == CameraState.ErrorType.CRITICAL) {
      onError(CameraMountError(CameraMountErrorCode.CONFIGURATION, cameraErrorMessage(error.code)))
    }
  }

  fun start() {
    if (active) return
    active = true
    val context = previewView.context
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
      onError(CameraMountError(
        CameraMountErrorCode.PERMISSION,
        "The app isn't allowed to use the camera. Request the camera permission first."
      ))
      return
    }
    previewView.previewStreamState.observeForever(streamObserver)
    val future = ProcessCameraProvider.getInstance(context)
    future.addListener({
      val ready = try {
        future.get()
      } catch (error: Exception) {
        onError(CameraMountError(CameraMountErrorCode.CONFIGURATION, "CameraX couldn't start: ${error.message}"))
        return@addListener
      }
      provider = ready
      if (active) bind()
    }, mainExecutor)
  }

  fun stop() {
    if (!active) return
    active = false
    previewView.previewStreamState.removeObserver(streamObserver)
    unbind()
  }

  fun takePicture(quality: Double, resolve: (CapturedPicture) -> Unit, reject: (Throwable) -> Unit) {
    if (camera == null) return reject(IllegalStateException("The camera isn't running."))
    previewView.display?.let { imageCapture.targetRotation = it.rotation }
    val cacheDir = previewView.context.cacheDir
    imageCapture.takePicture(encoder, object : ImageCapture.OnImageCapturedCallback() {
      override fun onCaptureSuccess(image: ImageProxy) {
        val result = try {
          Result.success(PictureFile.write(image, quality, cacheDir))
        } catch (error: Exception) {
          Result.failure(error)
        } finally {
          image.close()
        }
        mainExecutor.execute { result.fold(resolve, reject) }
      }

      override fun onError(exception: ImageCaptureException) {
        val error = IllegalStateException("The camera couldn't take the picture: ${exception.message}", exception)
        mainExecutor.execute { reject(error) }
      }
    })
  }

  private fun bind() {
    val provider = provider ?: return
    unbind()
    val selector = if (facing == CameraFacing.FRONT) CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA
    val hasCamera = try {
      provider.hasCamera(selector)
    } catch (_: Exception) {
      false
    }
    if (!hasCamera) {
      val side = if (facing == CameraFacing.FRONT) "front" else "back"
      onError(CameraMountError(CameraMountErrorCode.UNAVAILABLE, "This device has no $side camera."))
      return
    }
    val owner = try {
      AndroidHost.activity
    } catch (error: IllegalStateException) {
      onError(CameraMountError(CameraMountErrorCode.CONFIGURATION, "There's no screen to show the camera on."))
      return
    }
    preview.surfaceProvider = previewView.surfaceProvider
    val bound = try {
      provider.bindToLifecycle(owner, selector, preview, imageCapture)
    } catch (error: RuntimeException) {
      onError(CameraMountError(CameraMountErrorCode.CONFIGURATION, "The camera couldn't open: ${error.message}"))
      return
    }
    camera = bound
    bound.cameraControl.setLinearZoom(zoom.coerceIn(0.0, 1.0).toFloat())
    bound.cameraInfo.cameraState.observeForever(cameraStateObserver)
  }

  private fun unbind() {
    camera?.cameraInfo?.cameraState?.removeObserver(cameraStateObserver)
    camera = null
    provider?.unbind(preview, imageCapture)
  }

  private fun cameraErrorMessage(code: Int): String = when (code) {
    CameraState.ERROR_CAMERA_IN_USE, CameraState.ERROR_MAX_CAMERAS_IN_USE -> "Another app is using the camera."
    CameraState.ERROR_CAMERA_DISABLED -> "The camera is disabled by a device policy."
    CameraState.ERROR_DO_NOT_DISTURB_MODE_ENABLED -> "Do Not Disturb is blocking the camera."
    else -> "The camera stopped (CameraX error $code)."
  }

  companion object {
    // Rotating and compressing a full-size picture is too slow for the main thread.
    private val encoder = Executors.newSingleThreadExecutor()
  }
}
