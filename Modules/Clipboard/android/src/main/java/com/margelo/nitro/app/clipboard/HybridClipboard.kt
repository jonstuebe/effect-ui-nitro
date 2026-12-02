package com.margelo.nitro.app.clipboard

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.util.Base64
import android.util.Patterns
import android.view.textclassifier.TextClassifier
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost
import java.io.ByteArrayOutputStream

/**
 * The system clipboard, `ClipboardManager`. A port of expo-clipboard's Android
 * module, trimmed to plain text, URLs and reading images.
 *
 * The `has*` checks read the primary clip's description only, which doesn't
 * show Android 12's "pasted from" toast; the `get*` reads do. Android 10 and
 * later return no clip while the app doesn't have focus.
 */
class HybridClipboard : HybridClipboardSpec() {
  private val listeners = mutableSetOf<Callback<(ClipboardChange) -> Unit>>()
  /** The description timestamp last reported, so one change is reported once. */
  private var reportedTimestamp = -1L

  // Read lazily: AndroidHost.context throws until the Activity attaches.
  private val context: Context get() = AndroidHost.context.applicationContext
  private val clipboard: ClipboardManager
    get() = context.getSystemService(ClipboardManager::class.java)
      ?: throw IllegalStateException("This device has no clipboard.")

  private val description: ClipDescription? get() = clipboard.primaryClipDescription
  private val firstItem: ClipData.Item?
    get() = clipboard.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)

  override fun getString(): Promise<String> = Promise.parallel {
    firstItem?.coerceToText(context)?.toString() ?: ""
  }

  override fun setString(text: String): Promise<Unit> = Promise.parallel {
    clipboard.setPrimaryClip(ClipData.newPlainText(null, text))
  }

  override fun hasString(): Promise<Boolean> = Promise.parallel { description?.hasText == true }

  override fun getUrl(): Promise<String?> = Promise.parallel {
    val item = firstItem ?: return@parallel null
    item.uri?.takeIf { it.isWeb }?.toString()
      ?: item.text?.toString()?.trim()?.takeIf { it.isWebUrl }
  }

  override fun setUrl(url: String): Promise<Unit> {
    val uri = Uri.parse(url)
    if (uri.scheme.isNullOrEmpty()) return Promise.rejected(IllegalArgumentException("\"$url\" isn't a valid URL."))
    return Promise.parallel {
      // Text as well as the URI, so apps that only paste text still get the link.
      val clipDescription = ClipDescription("URL", arrayOf(ClipDescription.MIMETYPE_TEXT_PLAIN, ClipDescription.MIMETYPE_TEXT_URILIST))
      clipboard.setPrimaryClip(ClipData(clipDescription, ClipData.Item(url, null, uri)))
    }
  }

  override fun hasUrl(): Promise<Boolean> = Promise.parallel { description?.hasUrl == true }

  override fun getImage(): Promise<ClipboardImage?> = Promise.parallel {
    if (description?.hasMimeType("image/*") != true) return@parallel null
    val uri = firstItem?.uri ?: return@parallel null
    val bitmap = try {
      context.contentResolver.openInputStream(uri)?.use(BitmapFactory::decodeStream)
    } catch (error: SecurityException) {
      throw IllegalStateException("This app isn't allowed to read the clipboard's image.", error)
    } ?: throw IllegalStateException("The clipboard's image couldn't be decoded.")
    val png = ByteArrayOutputStream().use { stream ->
      bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, stream)
      stream.toByteArray()
    }
    ClipboardImage(
      "data:image/png;base64,${Base64.encodeToString(png, Base64.NO_WRAP)}",
      bitmap.width.toDouble(),
      bitmap.height.toDouble()
    )
  }

  override fun hasImage(): Promise<Boolean> = Promise.parallel { description?.hasMimeType("image/*") == true }

  // Listeners are added and removed on the JS thread, and changes arrive on
  // the main Looper, so the set is only touched under its own lock.
  override fun addChangeListener(listener: Callback<(change: ClipboardChange) -> Unit>): ListenerSubscription {
    val first = synchronized(listeners) {
      listeners.add(listener)
      listeners.size == 1
    }
    if (first) {
      reportedTimestamp = description?.timestamp ?: -1L
      clipboard.addPrimaryClipChangedListener(onChange)
    }
    val remove: Callback<() -> Unit> = Callback.native {
      val last = synchronized(listeners) { listeners.remove(listener) && listeners.isEmpty() }
      if (last) clipboard.removePrimaryClipChangedListener(onChange)
      Unit
    }
    return ListenerSubscription(remove)
  }

  // Android calls this more than once for some changes; the clip's timestamp
  // tells a new clip from a repeat.
  private val onChange = ClipboardManager.OnPrimaryClipChangedListener {
    val clip = description
    val timestamp = clip?.timestamp ?: -1L
    if (clip != null && timestamp == reportedTimestamp) return@OnPrimaryClipChangedListener
    reportedTimestamp = timestamp
    val contentTypes = listOfNotNull(
      ClipboardContentType.PLAIN_TEXT.takeIf { clip?.hasText == true },
      ClipboardContentType.URL.takeIf { clip?.hasUrl == true },
      ClipboardContentType.IMAGE.takeIf { clip?.hasMimeType("image/*") == true }
    )
    val change = ClipboardChange(contentTypes.toTypedArray())
    val current = synchronized(listeners) { listeners.toList() }
    for (listener in current) listener.callAndForget(change)
  }

  companion object : HybridClipboardSpec.Companion {
    override fun constructor() = HybridClipboard()
  }
}

private val ClipDescription.hasText: Boolean
  get() = hasMimeType(ClipDescription.MIMETYPE_TEXT_PLAIN) || hasMimeType(ClipDescription.MIMETYPE_TEXT_HTML)

/**
 * A URI clip, or (Android 12+) text the system classified as a URL. Neither
 * reads the clip itself.
 */
private val ClipDescription.hasUrl: Boolean
  get() = hasMimeType(ClipDescription.MIMETYPE_TEXT_URILIST) ||
    (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
      classificationStatus == ClipDescription.CLASSIFICATION_COMPLETE &&
      getConfidenceScore(TextClassifier.TYPE_URL) >= 0.5f)

private val Uri.isWeb: Boolean get() = scheme == "http" || scheme == "https"

private val String.isWebUrl: Boolean
  get() = Patterns.WEB_URL.matcher(this).matches() && Uri.parse(this).isWeb
