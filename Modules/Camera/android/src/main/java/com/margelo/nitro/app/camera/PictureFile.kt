package com.margelo.nitro.app.camera

import android.graphics.Bitmap
import android.graphics.Matrix
import android.net.Uri
import androidx.camera.core.ImageProxy
import java.io.File
import java.util.UUID
import kotlin.math.roundToInt

/** Writes a captured frame upright, as a JPEG in the cache directory. */
internal object PictureFile {
  fun write(image: ImageProxy, quality: Double, cacheDir: File): CapturedPicture {
    val captured = image.toBitmap()
    val rotation = image.imageInfo.rotationDegrees
    // CameraX reports the turn the sensor's frame needs; apply it, so the
    // file and its size are upright without reading EXIF.
    val upright = if (rotation == 0) captured else Bitmap.createBitmap(
      captured, 0, 0, captured.width, captured.height, Matrix().apply { postRotate(rotation.toFloat()) }, true
    )
    val directory = File(cacheDir, "Camera").apply { mkdirs() }
    val file = File(directory, "${UUID.randomUUID()}.jpg")
    try {
      file.outputStream().use { stream ->
        val jpegQuality = (quality.coerceIn(0.0, 1.0) * 100).roundToInt()
        check(upright.compress(Bitmap.CompressFormat.JPEG, jpegQuality, stream)) { "The picture couldn't be encoded." }
      }
      return CapturedPicture(Uri.fromFile(file).toString(), upright.width.toDouble(), upright.height.toDouble())
    } finally {
      if (upright !== captured) upright.recycle()
      captured.recycle()
    }
  }
}
