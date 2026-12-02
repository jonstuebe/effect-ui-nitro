package com.margelo.nitro.app.imagepicker

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.ActivityAttachment
import com.margelo.nitro.renderer.AndroidHost
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors

/**
 * The system pickers through the Activity's result registry: the photo
 * picker (`PickVisualMedia`, which falls back to the document picker where
 * there's no photo picker) and the camera app (`TakePicture`, writing to a
 * FileProvider URI in our cache). Calls arrive on the main Looper.
 *
 * Picked files are copied into cache/ImagePicker, the way expo-image-picker
 * does it: a picker's content:// grant ends with the Activity.
 */
class HybridImagePicker : HybridImagePickerSpec(), ActivityAttachment {
  /** The open picker. One at a time, like the system shows them. */
  private class Request(val promise: Promise<PickerResult>) {
    val key = "app.imagepicker.${UUID.randomUUID()}"
    var launcher: ActivityResultLauncher<*>? = null
    /** Registers the launcher with an Activity's registry under `key`. */
    var register: (FragmentActivity) -> Unit = {}
  }

  private var pending: Request? = null
  private val io = Executors.newSingleThreadExecutor()
  private val main = Handler(Looper.getMainLooper())

  private val activity: FragmentActivity?
    get() = try {
      AndroidHost.activity
    } catch (_: IllegalStateException) {
      null
    }

  init {
    AndroidHost.register(this)
  }

  override fun launchImageLibrary(options: LibraryOptions): Promise<PickerResult> {
    if (pending != null) return Promise.rejected(IllegalStateException("A picker is already open."))
    val activity = activity
      ?: return Promise.rejected(IllegalStateException("There's no screen to show the picker over."))

    val input = PickVisualMediaRequest.Builder()
      .setMediaType(
        when (options.mediaTypes) {
          PickerMediaTypes.IMAGES -> ActivityResultContracts.PickVisualMedia.ImageOnly
          PickerMediaTypes.VIDEOS -> ActivityResultContracts.PickVisualMedia.VideoOnly
          PickerMediaTypes.ALL -> ActivityResultContracts.PickVisualMedia.ImageAndVideo
        }
      )
      .build()
    val limit = options.selectionLimit.toInt()
    val request = Request(Promise())
    val onPicked = { uris: List<Uri> -> finish(request) { copyPicked(it, uris, options.quality) } }
    val register: (FragmentActivity) -> ActivityResultLauncher<PickVisualMediaRequest> = { owner ->
      val registry = owner.activityResultRegistry
      val launcher = if (limit == 1) {
        registry.register(request.key, ActivityResultContracts.PickVisualMedia()) { uri -> onPicked(listOfNotNull(uri)) }
      } else {
        registry.register(request.key, multipleContract(limit)) { uris -> onPicked(uris) }
      }
      request.launcher = launcher
      launcher
    }
    request.register = { register(it) }
    return start(request) { register(activity).launch(input) }
  }

  override fun launchCamera(options: CameraOptions): Promise<PickerResult> {
    if (pending != null) return Promise.rejected(IllegalStateException("A picker is already open."))
    val activity = activity
      ?: return Promise.rejected(IllegalStateException("There's no screen to show the camera over."))
    if (!activity.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) {
      return Promise.rejected(IllegalStateException("This device has no camera."))
    }
    // With CAMERA declared, Android refuses to start the camera app until it's granted.
    if (ContextCompat.checkSelfPermission(activity, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
      return Promise.rejected(IllegalStateException("The camera permission isn't granted."))
    }

    val file: File
    val uri: Uri
    try {
      file = MediaFiles.newFile(activity, "jpg")
      uri = FileProvider.getUriForFile(activity, "${activity.packageName}.imagepicker.fileprovider", file)
    } catch (error: IllegalArgumentException) {
      return Promise.rejected(
        IllegalStateException("This app's AndroidManifest.xml doesn't declare the image picker's FileProvider.", error)
      )
    }
    val request = Request(Promise())
    val onTaken = { saved: Boolean ->
      finish(request) {
        if (saved && file.length() > 0) {
          PickerResult(false, arrayOf(MediaFiles.describeCameraPhoto(file, options.quality)))
        } else {
          file.delete()
          PickerResult(true, arrayOf())
        }
      }
    }
    val register: (FragmentActivity) -> ActivityResultLauncher<Uri> = { owner ->
      val launcher = owner.activityResultRegistry.register(request.key, ActivityResultContracts.TakePicture()) { onTaken(it) }
      request.launcher = launcher
      launcher
    }
    request.register = { register(it) }
    return start(request) {
      try {
        register(activity).launch(uri)
      } catch (error: ActivityNotFoundException) {
        throw IllegalStateException("There's no camera app to take the photo.", error)
      }
    }
  }

  private fun start(request: Request, launch: () -> Unit): Promise<PickerResult> {
    pending = request
    try {
      launch()
    } catch (error: RuntimeException) {
      request.launcher?.unregister()
      pending = null
      return Promise.rejected(error)
    }
    return request.promise
  }

  /** Unregisters, then does the copying off the main thread and settles the promise back on it. */
  private fun finish(request: Request, work: (Context) -> PickerResult) {
    if (pending !== request) return
    request.launcher?.unregister()
    pending = null
    val context = AndroidHost.context.applicationContext
    io.execute {
      val outcome = runCatching { work(context) }
      main.post {
        outcome.fold(
          onSuccess = { request.promise.resolve(it) },
          onFailure = { request.promise.reject(it) }
        )
      }
    }
  }

  private fun copyPicked(context: Context, uris: List<Uri>, quality: Double): PickerResult =
    // No selection is how the photo picker reports Back or Cancel.
    if (uris.isEmpty()) PickerResult(true, arrayOf())
    else PickerResult(false, uris.map { MediaFiles.copy(context, it, quality) }.toTypedArray())

  /** Multiple selection, capped at what the system picker allows (it fails above it). */
  private fun multipleContract(limit: Int): ActivityResultContracts.PickMultipleVisualMedia {
    val max = if (Build.VERSION.SDK_INT >= 33) MediaStore.getPickImagesMaxLimit() else Int.MAX_VALUE
    return if (limit <= 0 || limit >= max) ActivityResultContracts.PickMultipleVisualMedia()
    else ActivityResultContracts.PickMultipleVisualMedia(limit)
  }

  // Re-register an open picker with a recreated Activity under the same
  // key: its registry then delivers the result the old one was waiting for.
  override fun onActivityAttached(activity: FragmentActivity) {
    val request = pending ?: return
    if (request.launcher != null) return
    request.register(activity)
  }

  override fun onActivityDetached() {
    // The old registry goes with its Activity. Unregistering would drop the
    // result the next one restores.
    pending?.launcher = null
  }

  companion object : HybridImagePickerSpec.Companion {
    override fun constructor() = HybridImagePicker()
  }
}
