package com.margelo.nitro.app.camera

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.camera.camera2.interop.Camera2CameraInfo
import androidx.camera.camera2.interop.ExperimentalCamera2Interop
import androidx.camera.core.Camera
import androidx.camera.core.CameraInfo
import androidx.camera.core.CameraSelector
import androidx.camera.core.CameraState
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.Observer
import com.margelo.nitro.renderer.AndroidHost
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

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
  private var owner: LifecycleOwner? = null
  private var active = false
  private val handler = Handler(Looper.getMainLooper())

  /**
   * Reports a camera that opened but never sends frames instead of leaving
   * the view starting forever. The emulator's back camera does that when it
   * passes through a host webcam the emulator can't read
   * (`hw.camera.back=webcam0`): its HAL logs "Unable to obtain video frame
   * from the camera" and stalls. Armed whenever frames are expected; waits while the app is in
   * the background, where CameraX closes the camera.
   */
  private val readyTimeout = object : Runnable {
    override fun run() {
      if (camera == null) return
      if (owner?.lifecycle?.currentState?.isAtLeast(Lifecycle.State.STARTED) != true) {
        handler.postDelayed(this, READY_TIMEOUT_MS)
        return
      }
      val hint = if (isEmulator) {
        " On the emulator, check the AVD's camera setting: a webcam camera needs the host's webcam, and allowing the emulator to use it; \"emulated\" always works."
      } else ""
      onError(CameraMountError(
        CameraMountErrorCode.TIMEOUT,
        "The camera opened but sent no frames within ${READY_TIMEOUT_MS / 1000} seconds.$hint"
      ))
    }
  }

  private fun armReadyTimeout() {
    handler.removeCallbacks(readyTimeout)
    handler.postDelayed(readyTimeout, READY_TIMEOUT_MS)
  }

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
  // It goes back to IDLE when the camera closes, as in the background, so
  // wait for frames again from then on.
  private val streamObserver = Observer<PreviewView.StreamState> { state ->
    if (state == PreviewView.StreamState.STREAMING) {
      handler.removeCallbacks(readyTimeout)
      onReady()
    } else if (camera != null) {
      armReadyTimeout()
    }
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
    if (previewView.previewStreamState.value != PreviewView.StreamState.STREAMING) {
      return reject(IllegalStateException("The camera isn't showing frames yet."))
    }
    previewView.display?.let { imageCapture.targetRotation = it.rotation }
    val cacheDir = previewView.context.cacheDir
    // A capture that never completes fails instead of hanging; whichever of
    // the result and the timeout comes first settles the promise.
    val settled = AtomicBoolean(false)
    val timeout = Runnable {
      if (settled.compareAndSet(false, true)) {
        reject(IllegalStateException("The camera didn't finish the picture within ${CAPTURE_TIMEOUT_MS / 1000} seconds."))
      }
    }
    handler.postDelayed(timeout, CAPTURE_TIMEOUT_MS)
    val settle = { result: Result<CapturedPicture> ->
      mainExecutor.execute {
        if (settled.compareAndSet(false, true)) {
          handler.removeCallbacks(timeout)
          result.fold(resolve, reject)
        }
      }
    }
    imageCapture.takePicture(encoder, object : ImageCapture.OnImageCapturedCallback() {
      override fun onCaptureSuccess(image: ImageProxy) {
        val result = try {
          Result.success(PictureFile.write(image, quality, cacheDir))
        } catch (error: Exception) {
          Result.failure(error)
        } finally {
          image.close()
        }
        settle(result)
      }

      override fun onError(exception: ImageCaptureException) {
        settle(Result.failure(IllegalStateException("The camera couldn't take the picture: ${exception.message}", exception)))
      }
    })
  }

  private fun bind() {
    val provider = provider ?: return
    unbind()
    val selector = primaryCameraSelector(facing)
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
    val activity = try {
      AndroidHost.activity
    } catch (error: IllegalStateException) {
      onError(CameraMountError(CameraMountErrorCode.CONFIGURATION, "There's no screen to show the camera on."))
      return
    }
    preview.surfaceProvider = previewView.surfaceProvider
    val bound = try {
      provider.bindToLifecycle(activity, selector, preview, imageCapture)
    } catch (error: RuntimeException) {
      onError(CameraMountError(CameraMountErrorCode.CONFIGURATION, "The camera couldn't open: ${error.message}"))
      return
    }
    camera = bound
    owner = activity
    armReadyTimeout()
    bound.cameraControl.setLinearZoom(zoom.coerceIn(0.0, 1.0).toFloat())
    bound.cameraInfo.cameraState.observeForever(cameraStateObserver)
  }

  private fun unbind() {
    handler.removeCallbacks(readyTimeout)
    owner = null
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

  /**
   * The facing's primary camera: the one with the lowest camera ID, as
   * phones list their main camera for each facing first (ID 0 and 1).
   * CameraX otherwise takes whichever its filtered list puts first, which
   * can be a secondary lens.
   */
  @OptIn(markerClass = [ExperimentalCamera2Interop::class])
  private fun primaryCameraSelector(facing: CameraFacing): CameraSelector {
    val lens = if (facing == CameraFacing.FRONT) CameraSelector.LENS_FACING_FRONT else CameraSelector.LENS_FACING_BACK
    return CameraSelector.Builder()
      .requireLensFacing(lens)
      .addCameraFilter { infos: List<CameraInfo> ->
        val primary = infos.minWithOrNull(compareBy<CameraInfo>(
          { cameraId(it)?.toIntOrNull() ?: Int.MAX_VALUE },
          { cameraId(it) ?: "" }
        ))
        listOfNotNull(primary)
      }
      .build()
  }

  @OptIn(markerClass = [ExperimentalCamera2Interop::class])
  private fun cameraId(info: CameraInfo): String? = try {
    Camera2CameraInfo.from(info).cameraId
  } catch (_: IllegalArgumentException) {
    null
  }

  companion object {
    private const val READY_TIMEOUT_MS = 10_000L
    private const val CAPTURE_TIMEOUT_MS = 15_000L

    // The emulator's goldfish/ranchu hardware.
    private val isEmulator = Build.HARDWARE == "ranchu" || Build.HARDWARE == "goldfish"

    // Rotating and compressing a full-size picture is too slow for the main thread.
    private val encoder = Executors.newSingleThreadExecutor()
  }
}
