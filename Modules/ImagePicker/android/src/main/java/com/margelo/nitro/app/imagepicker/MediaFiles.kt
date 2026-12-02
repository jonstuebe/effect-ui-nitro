package com.margelo.nitro.app.imagepicker

import android.content.ContentUris
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import androidx.exifinterface.media.ExifInterface
import java.io.File
import java.io.IOException
import java.util.UUID

/** Copies picked media into cache/ImagePicker and describes it. Runs off the main thread. */
internal object MediaFiles {
  fun newFile(context: Context, extension: String): File {
    val directory = File(context.cacheDir, "ImagePicker")
    directory.mkdirs()
    return File(directory, "${UUID.randomUUID()}.$extension")
  }

  fun copy(context: Context, uri: Uri, quality: Double): PickedAsset {
    val resolver = context.contentResolver
    val mimeType = resolver.getType(uri)
    val fileName = displayName(context, uri)
    val isVideo = mimeType?.startsWith("video/") == true
    val extension = mimeType?.let { MimeTypeMap.getSingleton().getExtensionFromMimeType(it) }
      ?: fileName?.substringAfterLast('.', "")?.takeIf { it.isNotEmpty() }
      ?: if (isVideo) "mp4" else "jpg"
    val file = newFile(context, extension)
    val input = resolver.openInputStream(uri) ?: throw IOException("The picked file couldn't be read.")
    input.use { source -> file.outputStream().use { source.copyTo(it) } }
    if (isVideo) return describeVideo(file, fileName, mimeType)
    if (quality < 1) return compress(file, quality, fileName?.substringBeforeLast('.')?.plus(".jpg"))
    val (width, height) = uprightSize(file)
    return PickedAsset(Uri.fromFile(file).toString(), width, height, PickedAssetType.IMAGE, fileName, file.length().toDouble(), mimeType, null)
  }

  /** The camera app has already written the photo, at full quality. */
  fun describeCameraPhoto(file: File, quality: Double): PickedAsset {
    if (quality < 1) return compress(file, quality, file.name)
    val (width, height) = uprightSize(file)
    return PickedAsset(Uri.fromFile(file).toString(), width, height, PickedAssetType.IMAGE, file.name, file.length().toDouble(), "image/jpeg", null)
  }

  /**
   * Re-encodes as JPEG, turned upright: the EXIF orientation that rotated it
   * doesn't survive `Bitmap.compress`.
   */
  private fun compress(source: File, quality: Double, fileName: String?): PickedAsset {
    val decoded = BitmapFactory.decodeFile(source.path) ?: throw IOException("The picked image couldn't be decoded.")
    val degrees = ExifInterface(source.path).rotationDegrees
    val bitmap = if (degrees == 0) decoded else {
      val rotated = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, Matrix().apply { postRotate(degrees.toFloat()) }, true)
      decoded.recycle()
      rotated
    }
    // Beside the source, in cache/ImagePicker.
    val file = File(source.parentFile, "${UUID.randomUUID()}.jpg")
    file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, (quality.coerceIn(0.0, 1.0) * 100).toInt(), it) }
    val width = bitmap.width.toDouble()
    val height = bitmap.height.toDouble()
    bitmap.recycle()
    source.delete()
    return PickedAsset(Uri.fromFile(file).toString(), width, height, PickedAssetType.IMAGE, fileName ?: file.name, file.length().toDouble(), "image/jpeg", null)
  }

  private fun describeVideo(file: File, fileName: String?, mimeType: String?): PickedAsset {
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(file.path)
      fun number(key: Int) = retriever.extractMetadata(key)?.toDoubleOrNull()
      val width = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH) ?: 0.0
      val height = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT) ?: 0.0
      // A portrait recording is stored landscape, with a rotation to apply.
      val rotation = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toInt() ?: 0
      val quarterTurn = rotation % 180 != 0
      return PickedAsset(
        Uri.fromFile(file).toString(),
        if (quarterTurn) height else width,
        if (quarterTurn) width else height,
        PickedAssetType.VIDEO,
        fileName,
        file.length().toDouble(),
        mimeType,
        number(MediaMetadataRetriever.METADATA_KEY_DURATION)
      )
    } catch (error: RuntimeException) {
      throw IOException("The picked video couldn't be read.", error)
    } finally {
      retriever.release()
    }
  }

  /** From the file's header, without decoding it, with EXIF rotation applied. */
  private fun uprightSize(file: File): Pair<Double, Double> {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, options)
    val width = options.outWidth.coerceAtLeast(0).toDouble()
    val height = options.outHeight.coerceAtLeast(0).toDouble()
    val degrees = try {
      ExifInterface(file.path).rotationDegrees
    } catch (_: IOException) {
      0
    }
    return if (degrees % 180 != 0) height to width else width to height
  }

  /**
   * The picked file's original name. The system photo picker hides it: its
   * DISPLAY_NAME is the MediaStore id plus an extension (`22.jpg`). For a
   * local item that id is the MediaStore row, so with the media permission
   * (the Media Library asks for it) the real name is read from there.
   */
  private fun displayName(context: Context, uri: Uri): String? =
    mediaStoreDisplayName(context, uri) ?: queryDisplayName(context, uri, OpenableColumns.DISPLAY_NAME)

  private fun mediaStoreDisplayName(context: Context, uri: Uri): String? {
    val segments = uri.pathSegments
    val isLocalPickerItem = uri.authority == MediaStore.AUTHORITY && segments.contains(LOCAL_PICKER_AUTHORITY)
    val id = uri.lastPathSegment?.toLongOrNull()
    if (!isLocalPickerItem || id == null) return null
    val row = ContentUris.withAppendedId(MediaStore.Files.getContentUri("external"), id)
    // Without the permission this throws or finds nothing: fall back to the picker's name.
    return try {
      queryDisplayName(context, row, MediaStore.MediaColumns.DISPLAY_NAME)
    } catch (_: SecurityException) {
      null
    } catch (_: IllegalArgumentException) {
      null
    }
  }

  private fun queryDisplayName(context: Context, uri: Uri, column: String): String? =
    context.contentResolver.query(uri, arrayOf(column), null, null, null)?.use { cursor ->
      if (cursor.moveToFirst()) cursor.getString(0)?.takeIf { it.isNotBlank() } else null
    }

  private const val LOCAL_PICKER_AUTHORITY = "com.android.providers.media.photopicker"
}
