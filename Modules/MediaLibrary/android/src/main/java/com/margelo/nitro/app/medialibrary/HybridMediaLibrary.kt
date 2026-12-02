package com.margelo.nitro.app.medialibrary

import android.Manifest
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.database.Cursor
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Size
import android.webkit.MimeTypeMap
import com.margelo.nitro.core.ArrayBuffer
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.suspendCancellableCoroutine
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.net.URI
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** A rejection JavaScript can type: the message starts with its `[Code]`. */
class MediaLibraryError(code: String, message: String, cause: Throwable? = null) :
  Exception("[$code] $message", cause)

/**
 * The photo library through MediaStore, as expo-media-library's Android
 * module does: one query over the Files collection for images and videos,
 * newest first, with buckets (the folders media live in) as albums.
 *
 * From Android 10 an app adds media by inserting a pending row and writing
 * to it, with no permission. Before that it writes into the public folder
 * itself and has the media scanner index the file, which needs
 * WRITE_EXTERNAL_STORAGE. An album is a folder, so putting an asset in one
 * copies the file there: moving another app's file needs the person's
 * consent through a system dialog on Android 11 and later.
 */
class HybridMediaLibrary : HybridMediaLibrarySpec() {
  // Read lazily: AndroidHost.context throws until the Activity attaches.
  private val context: Context get() = AndroidHost.context.applicationContext

  // Every call is blocking I/O or waits on the media scanner.
  private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

  override fun saveToLibrary(localUri: String): Promise<Unit> {
    val file = mediaFile(localUri)
    requireWriteAccess()
    return Promise.async(scope) {
      insert(file.file::inputStream, file.file.name, file.mimeType, file.type, relativePath = null)
      Unit
    }
  }

  override fun createAsset(localUri: String, albumId: String?): Promise<NativeAsset> {
    val file = mediaFile(localUri)
    requireWriteAccess()
    // The app sees its own files without a permission, but finding an album means reading others'.
    if (albumId != null) requireReadAccess()
    return Promise.async(scope) {
      val folder = albumId?.let(::albumFolder)
      val uri = insert(file.file::inputStream, file.file.name, file.mimeType, file.type, folder)
      val asset = assetAt(uri) ?: throw MediaLibraryError("Failed", "MediaStore didn't return the new asset.")
      withDecodedSize(asset, uri)
    }
  }

  override fun getAssets(options: NativeAssetsOptions): Promise<NativeAssetPage> {
    requireReadAccess()
    val first = options.first.toInt()
    if (first < 1) throw MediaLibraryError("Failed", "`first` must be at least 1.")
    val offset = offset(options.after)
    val types = options.mediaTypes.distinct().map {
      if (it == MediaType.PHOTO) MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE else MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO
    }
    if (types.isEmpty()) throw MediaLibraryError("Failed", "Ask for at least one media type.")
    return Promise.async(scope) {
      var selection = "${MediaStore.Files.FileColumns.MEDIA_TYPE} IN (${types.joinToString(",")})"
      val args = mutableListOf<String>()
      options.albumId?.let {
        selection += " AND $BUCKET_ID = ?"
        args += it
      }
      query(selection, args.toTypedArray()) { cursor ->
        val assets = mutableListOf<NativeAsset>()
        // Expo pages this way too: MediaStore only takes LIMIT/OFFSET as query arguments from Android 11.
        if (cursor.moveToPosition(offset)) {
          do {
            assets += readAsset(cursor)
          } while (assets.size < first && cursor.moveToNext())
        }
        val end = minOf(offset + assets.size, cursor.count).coerceAtLeast(offset)
        NativeAssetPage(
          assets = assets.toTypedArray(),
          endCursor = end.toString(),
          hasNextPage = end < cursor.count,
          totalCount = cursor.count.toDouble()
        )
      }
    }
  }

  override fun getAssetInfo(assetId: String): Promise<NativeAssetInfo> {
    requireReadAccess()
    return Promise.async(scope) {
      val (asset, path) = query("${MediaStore.MediaColumns._ID} = ? AND $MEDIA_SELECTION", arrayOf(rowId(assetId))) { cursor ->
        if (!cursor.moveToFirst()) null else readAsset(cursor) to cursor.getString(cursor.getColumnIndexOrThrow(DATA))
      } ?: throw notFound(assetId)
      // `_data` is deprecated but still filled in, and readable with the media permission.
      NativeAssetInfo(asset, path?.takeIf { File(it).exists() }?.let { Uri.fromFile(File(it)).toString() })
    }
  }

  override fun loadThumbnail(assetId: String, width: Double, height: Double): Promise<ArrayBuffer> {
    requireReadAccess()
    if (width <= 0 || height <= 0) throw MediaLibraryError("Failed", "A thumbnail needs a width and height above 0.")
    return Promise.async(scope) {
      val asset = assetWithId(assetId) ?: throw notFound(assetId)
      val bitmap = try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          context.contentResolver.loadThumbnail(Uri.parse(asset.uri), Size(width.toInt(), height.toInt()), null)
        } else {
          legacyThumbnail(asset)
        }
      } catch (error: Exception) {
        throw MediaLibraryError("Failed", "No thumbnail for $assetId: ${error.message}", error)
      } ?: throw MediaLibraryError("Failed", "No thumbnail for $assetId.")
      val jpeg = ByteArrayOutputStream()
      bitmap.compress(Bitmap.CompressFormat.JPEG, 85, jpeg)
      ArrayBuffer.copy(jpeg.toByteArray())
    }
  }

  override fun getAlbums(): Promise<Array<NativeAlbum>> {
    requireReadAccess()
    return Promise.async(scope) {
      val albums = LinkedHashMap<String, NativeAlbum>()
      query(MEDIA_SELECTION, emptyArray()) { cursor ->
        val idColumn = cursor.getColumnIndexOrThrow(BUCKET_ID)
        val nameColumn = cursor.getColumnIndexOrThrow(BUCKET_DISPLAY_NAME)
        while (cursor.moveToNext()) {
          val id = cursor.getString(idColumn) ?: continue
          val album = albums[id]
          albums[id] = album?.copy(assetCount = album.assetCount + 1)
            ?: NativeAlbum(id, cursor.getString(nameColumn) ?: "", 1.0)
        }
      }
      albums.values.toTypedArray()
    }
  }

  override fun createAlbum(title: String, assetId: String?): Promise<NativeAlbum> {
    if (title.isBlank() || title.contains('/')) {
      throw MediaLibraryError("Failed", "\"$title\" can't be an album name: it's a folder name, so no slashes.")
    }
    if (assetId == null) {
      throw MediaLibraryError("Failed", "On Android an album is a folder of media, so it needs an asset to start with.")
    }
    requireReadAccess()
    requireWriteAccess()
    return Promise.async(scope) {
      val asset = assetWithId(assetId) ?: throw notFound(assetId)
      val base = if (asset.mediaType == MediaType.PHOTO) Environment.DIRECTORY_PICTURES else Environment.DIRECTORY_MOVIES
      val copy = copyIntoFolder(asset, "$base/$title/")
      val bucket = query("${MediaStore.MediaColumns._ID} = ?", arrayOf(ContentUris.parseId(copy).toString())) { cursor ->
        if (cursor.moveToFirst()) cursor.getString(cursor.getColumnIndexOrThrow(BUCKET_ID)) else null
      } ?: throw MediaLibraryError("Failed", "MediaStore didn't return the new album.")
      NativeAlbum(bucket, title, 1.0)
    }
  }

  override fun addAssetsToAlbum(assetIds: Array<String>, albumId: String): Promise<Unit> {
    requireReadAccess()
    requireWriteAccess()
    return Promise.async(scope) {
      val folder = albumFolder(albumId)
      val assets = assetIds.map { assetWithId(it) ?: throw notFound(it) }
      for (asset in assets) copyIntoFolder(asset, folder)
    }
  }

  // Files

  private class MediaFile(val file: File, val mimeType: String, val type: MediaType)

  private fun mediaFile(localUri: String): MediaFile {
    val file = try {
      if (localUri.startsWith("/")) File(localUri) else File(URI(localUri))
    } catch (error: IllegalArgumentException) {
      throw MediaLibraryError("Failed", "$localUri isn't a file:// URI.", error)
    }
    if (!file.isFile) throw MediaLibraryError("NotFound", "There's no file at $localUri.")
    val mimeType = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase())
    val type = when {
      mimeType?.startsWith("image/") == true -> MediaType.PHOTO
      mimeType?.startsWith("video/") == true -> MediaType.VIDEO
      else -> throw MediaLibraryError("Failed", "${file.name} isn't an image or a video, judging by its extension.")
    }
    return MediaFile(file, mimeType, type)
  }

  /**
   * Adds media to the shared collection, in `relativePath` (such as
   * `Pictures/Album/`) or the type's default folder, and returns its URI.
   */
  private suspend fun insert(
    open: () -> InputStream,
    name: String,
    mimeType: String,
    type: MediaType,
    relativePath: String?
  ): Uri {
    val defaultFolder = if (type == MediaType.PHOTO) Environment.DIRECTORY_PICTURES else Environment.DIRECTORY_MOVIES
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      val resolver = context.contentResolver
      val collection = if (type == MediaType.PHOTO) {
        MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
      } else {
        MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
      }
      val values = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, name)
        put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
        put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath ?: defaultFolder)
        // Hidden from other apps until the bytes are written.
        put(MediaStore.MediaColumns.IS_PENDING, 1)
      }
      val uri = try {
        resolver.insert(collection, values)
      } catch (error: Exception) {
        throw MediaLibraryError("Failed", "MediaStore refused $name: ${error.message}", error)
      } ?: throw MediaLibraryError("Failed", "MediaStore refused $name.")
      try {
        val output = resolver.openOutputStream(uri) ?: throw MediaLibraryError("Failed", "MediaStore gave no file to write.")
        output.use { out -> open().use { it.copyTo(out) } }
        resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
      } catch (error: Exception) {
        resolver.delete(uri, null, null)
        throw error as? MediaLibraryError ?: MediaLibraryError("Failed", "Couldn't write $name: ${error.message}", error)
      }
      return uri
    }
    @Suppress("DEPRECATION")
    val root = Environment.getExternalStorageDirectory()
    val folder = File(root, relativePath ?: defaultFolder)
    if (!folder.isDirectory && !folder.mkdirs()) throw MediaLibraryError("Failed", "Couldn't make $folder.")
    val target = uniqueFile(folder, name)
    try {
      target.outputStream().use { out -> open().use { it.copyTo(out) } }
    } catch (error: Exception) {
      target.delete()
      throw MediaLibraryError("Failed", "Couldn't write $target: ${error.message}", error)
    }
    return scan(target, mimeType)
  }

  private fun uniqueFile(folder: File, name: String): File {
    var file = File(folder, name)
    var n = 1
    while (file.exists()) file = File(folder, "${name.substringBeforeLast('.')} ($n).${name.substringAfterLast('.')}").also { n++ }
    return file
  }

  /** Has the media scanner index a file, and returns its MediaStore URI. */
  private suspend fun scan(file: File, mimeType: String): Uri = suspendCancellableCoroutine { continuation ->
    MediaScannerConnection.scanFile(context, arrayOf(file.absolutePath), arrayOf(mimeType)) { _, uri ->
      if (uri != null) {
        continuation.resume(uri)
      } else {
        continuation.resumeWithException(MediaLibraryError("Failed", "The media scanner didn't index $file."))
      }
    }
  }

  private suspend fun copyIntoFolder(asset: NativeAsset, relativePath: String): Uri {
    val source = Uri.parse(asset.uri)
    val mimeType = context.contentResolver.getType(source)
      ?: if (asset.mediaType == MediaType.PHOTO) "image/jpeg" else "video/mp4"
    val open = {
      context.contentResolver.openInputStream(source) ?: throw MediaLibraryError("NotFound", "Asset ${asset.id} has no file.")
    }
    return insert(open, asset.filename, mimeType, asset.mediaType, relativePath)
  }

  /** The folder an album's media are in, relative to the storage root, ending in `/`. */
  private fun albumFolder(albumId: String): String =
    query("$BUCKET_ID = ? AND $MEDIA_SELECTION", arrayOf(albumId)) { cursor ->
      if (!cursor.moveToFirst()) return@query null
      val path = cursor.getString(cursor.getColumnIndexOrThrow(DATA)) ?: return@query null
      @Suppress("DEPRECATION")
      val root = Environment.getExternalStorageDirectory().absolutePath
      File(path).parentFile?.absolutePath?.removePrefix(root)?.trim('/')?.let { "$it/" }
    } ?: throw MediaLibraryError("NotFound", "There's no album $albumId.")

  // Queries

  private fun <A> query(selection: String, args: Array<String>, read: (Cursor) -> A): A {
    val cursor = try {
      context.contentResolver.query(FILES, PROJECTION, selection, args, SORT)
    } catch (error: SecurityException) {
      throw MediaLibraryError("PermissionDenied", "The app can't read the photo library: request media-library first.", error)
    } ?: throw MediaLibraryError("Failed", "MediaStore returned nothing.")
    return cursor.use(read)
  }

  private fun assetWithId(id: String): NativeAsset? =
    query("${MediaStore.MediaColumns._ID} = ? AND $MEDIA_SELECTION", arrayOf(rowId(id))) { cursor ->
      if (cursor.moveToFirst()) readAsset(cursor) else null
    }

  private fun assetAt(uri: Uri): NativeAsset? = assetWithId(ContentUris.parseId(uri).toString())

  private fun readAsset(cursor: Cursor): NativeAsset {
    fun long(column: String) = cursor.getLong(cursor.getColumnIndexOrThrow(column))
    val id = long(MediaStore.MediaColumns._ID)
    val isVideo = cursor.getInt(cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns.MEDIA_TYPE)) ==
      MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO
    val collection = if (isVideo) MediaStore.Video.Media.EXTERNAL_CONTENT_URI else MediaStore.Images.Media.EXTERNAL_CONTENT_URI
    // MediaStore stores the encoded size; a photo turned on its side shows the other way round.
    val sideways = long(ORIENTATION).toInt() % 180 == 90
    val width = long(MediaStore.MediaColumns.WIDTH).toDouble()
    val height = long(MediaStore.MediaColumns.HEIGHT).toDouble()
    val added = long(MediaStore.MediaColumns.DATE_ADDED) * 1000
    return NativeAsset(
      id = id.toString(),
      filename = cursor.getString(cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME)) ?: "",
      uri = ContentUris.withAppendedId(collection, id).toString(),
      mediaType = if (isVideo) MediaType.VIDEO else MediaType.PHOTO,
      width = if (sideways) height else width,
      height = if (sideways) width else height,
      // Files the app saved have no date taken.
      creationTime = long(DATE_TAKEN).takeIf { it > 0 }?.toDouble() ?: added.toDouble(),
      modificationTime = long(MediaStore.MediaColumns.DATE_MODIFIED) * 1000.0,
      duration = if (isVideo) long(DURATION) / 1000.0 else 0.0
    )
  }

  /** A just-written photo may not be measured yet; read its size from the file. */
  private fun withDecodedSize(asset: NativeAsset, uri: Uri): NativeAsset {
    if (asset.width > 0 || asset.mediaType != MediaType.PHOTO) return asset
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
    return asset.copy(width = bounds.outWidth.coerceAtLeast(0).toDouble(), height = bounds.outHeight.coerceAtLeast(0).toDouble())
  }

  @Suppress("DEPRECATION")
  private fun legacyThumbnail(asset: NativeAsset): Bitmap? {
    val id = asset.id.toLong()
    return if (asset.mediaType == MediaType.VIDEO) {
      MediaStore.Video.Thumbnails.getThumbnail(context.contentResolver, id, MediaStore.Video.Thumbnails.MINI_KIND, null)
    } else {
      MediaStore.Images.Thumbnails.getThumbnail(context.contentResolver, id, MediaStore.Images.Thumbnails.MINI_KIND, null)
    }
  }

  /** Accepts the `uri` too, whose last segment is the row id. */
  private fun rowId(id: String): String =
    if (id.startsWith("content://")) Uri.parse(id).lastPathSegment ?: id else id

  /** Cursors are offsets into the sorted rows, the same as on iOS. */
  private fun offset(cursor: String?): Int {
    if (cursor == null) return 0
    return cursor.toIntOrNull()?.takeIf { it >= 0 }
      ?: throw MediaLibraryError("Failed", "\"$cursor\" isn't a cursor from getAssets.")
  }

  private fun notFound(id: String) = MediaLibraryError("NotFound", "There's no asset $id, or the app can't see it.")

  // Permissions

  private fun granted(permission: String) = context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

  private fun requireReadAccess() {
    val readable = when {
      Build.VERSION.SDK_INT >= 34 -> granted(Manifest.permission.READ_MEDIA_IMAGES) ||
        granted(Manifest.permission.READ_MEDIA_VIDEO) ||
        // The person picked some photos: queries return only those.
        granted(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
      Build.VERSION.SDK_INT >= 33 -> granted(Manifest.permission.READ_MEDIA_IMAGES) || granted(Manifest.permission.READ_MEDIA_VIDEO)
      else -> granted(Manifest.permission.READ_EXTERNAL_STORAGE)
    }
    if (!readable) throw MediaLibraryError("PermissionDenied", "The app can't read the photo library: request media-library first.")
  }

  private fun requireWriteAccess() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && !granted(Manifest.permission.WRITE_EXTERNAL_STORAGE)) {
      throw MediaLibraryError("PermissionDenied", "The app can't add to the photo library: request media-library-write-only first.")
    }
  }

  companion object : HybridMediaLibrarySpec.Companion {
    override fun constructor() = HybridMediaLibrary()

    private val FILES: Uri = MediaStore.Files.getContentUri("external")

    // Spelled out: the MediaColumns constants for these are API 29, and the
    // columns are older than that.
    private const val BUCKET_ID = "bucket_id"
    private const val BUCKET_DISPLAY_NAME = "bucket_display_name"
    private const val DATE_TAKEN = "datetaken"
    private const val DURATION = "duration"
    private const val ORIENTATION = "orientation"
    private const val DATA = "_data"

    private val MEDIA_SELECTION = "${MediaStore.Files.FileColumns.MEDIA_TYPE} IN " +
      "(${MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE},${MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO})"

    private val PROJECTION = arrayOf(
      MediaStore.MediaColumns._ID,
      MediaStore.MediaColumns.DISPLAY_NAME,
      MediaStore.Files.FileColumns.MEDIA_TYPE,
      MediaStore.MediaColumns.WIDTH,
      MediaStore.MediaColumns.HEIGHT,
      MediaStore.MediaColumns.DATE_ADDED,
      MediaStore.MediaColumns.DATE_MODIFIED,
      DATE_TAKEN,
      DURATION,
      ORIENTATION,
      BUCKET_ID,
      BUCKET_DISPLAY_NAME,
      DATA
    )

    // Newest added first, which for photos the camera took is newest taken.
    private val SORT = "${MediaStore.MediaColumns.DATE_ADDED} DESC, ${MediaStore.MediaColumns._ID} DESC"
  }
}
