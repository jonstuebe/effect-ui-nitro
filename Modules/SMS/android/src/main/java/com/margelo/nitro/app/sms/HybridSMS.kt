package com.margelo.nitro.app.sms

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.provider.Telephony
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost
import java.io.File
import java.io.IOException

/**
 * The SMS composer, after expo-sms: the messaging app, opened with an
 * `smsto:` intent, or `ACTION_SEND` when there are attachments. Calls arrive
 * on the main Looper, like the rest of the app's Android UI code.
 *
 * The messaging app doesn't say whether anything was sent, so the promise
 * resolves `unknown` when the app's Activity resumes after it, as Expo does.
 */
class HybridSMS : HybridSMSSpec() {
  private var pending: Promise<SMSResponse>? = null

  override fun isAvailable(): Boolean {
    val activity = try {
      AndroidHost.activity
    } catch (error: IllegalStateException) {
      return false
    }
    // Needs the <queries> entry for smsto: in the app's manifest on Android 11+.
    return smsIntent(emptyList()).resolveActivity(activity.packageManager) != null
  }

  override fun sendSMS(addresses: Array<String>, message: String, attachments: Array<SMSAttachment>): Promise<SMSResponse> {
    if (pending != null) return Promise.resolved(failure(SMSError.ALREADYCOMPOSING, "A message composer is already open."))
    val activity = try {
      AndroidHost.activity
    } catch (error: IllegalStateException) {
      return Promise.resolved(failure(SMSError.FAILED, "There's no screen to show the message composer over."))
    }

    // Attachments first, so a bad one is reported even where texts can't be sent.
    val files = attachments.map { attachment ->
      shareable(activity, attachment).getOrElse { error ->
        return Promise.resolved(failure(SMSError.BADATTACHMENT, error.message ?: "Couldn't attach ${attachment.uri}.", attachment.uri))
      }
    }
    val recipients = addresses.filter { it.isNotBlank() }
    val intent = if (files.isEmpty()) smsIntent(recipients) else sendIntent(recipients, files)
    intent.putExtra("sms_body", message)
    // Some messaging apps close after sending and return here, rather than showing the thread.
    intent.putExtra("exit_on_sent", true)
    intent.putExtra("compose_mode", true)
    // ACTION_SEND goes to the default messaging app, as Expo does, not a chooser of every sharing app.
    if (files.isNotEmpty()) {
      val sms = Telephony.Sms.getDefaultSmsPackage(activity)
        ?: return Promise.resolved(failure(SMSError.UNAVAILABLE, "There's no default messaging app to send attachments with."))
      intent.setPackage(sms)
    }
    if (intent.resolveActivity(activity.packageManager) == null) {
      return Promise.resolved(failure(SMSError.UNAVAILABLE, "No app on this device can send text messages."))
    }

    val promise = Promise<SMSResponse>()
    pending = promise
    // Adding the observer replays the events up to RESUMED, so wait for a
    // pause first: the messaging app covering the Activity.
    var paused = false
    val lifecycle = activity.lifecycle
    val observer = object : LifecycleEventObserver {
      override fun onStateChanged(source: LifecycleOwner, event: Lifecycle.Event) {
        when (event) {
          Lifecycle.Event.ON_PAUSE -> paused = true
          Lifecycle.Event.ON_RESUME, Lifecycle.Event.ON_DESTROY -> {
            if (event == Lifecycle.Event.ON_RESUME && !paused) return
            lifecycle.removeObserver(this)
            pending = null
            promise.resolve(SMSResponse(SMSResult.UNKNOWN, null, null, null))
          }
          else -> {}
        }
      }
    }
    lifecycle.addObserver(observer)

    try {
      activity.startActivity(intent)
    } catch (error: ActivityNotFoundException) {
      lifecycle.removeObserver(observer)
      pending = null
      promise.resolve(failure(SMSError.UNAVAILABLE, "No app on this device can send text messages."))
    } catch (error: RuntimeException) {
      lifecycle.removeObserver(observer)
      pending = null
      promise.resolve(failure(SMSError.FAILED, error.message ?: "Couldn't open the messaging app."))
    }
    return promise
  }

  /** A file the messaging app may read: a content:// URI from a FileProvider, and its MIME type. */
  private class Shareable(val uri: Uri, val mimeType: String)

  private fun shareable(activity: Activity, attachment: SMSAttachment): Result<Shareable> = runCatching {
    val uri = Uri.parse(attachment.uri)
    if (uri.scheme != "file" || uri.path == null) throw IOException("${attachment.uri} isn't a file:// URI.")
    var file = File(uri.path!!)
    if (!file.isFile || !file.canRead()) throw IOException("Couldn't read ${file.name}.")
    val mimeType = attachment.mimeType
      ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase())
      ?: throw IOException("Couldn't tell what kind of file ${file.name} is. Give its mimeType.")
    // The provider only serves cache/SMS, so a file anywhere else, or sent
    // under another name, is copied there first.
    val target = File(File(activity.cacheDir, "SMS"), File(attachment.filename ?: file.name).name)
    if (file.canonicalPath != target.canonicalPath) {
      target.parentFile?.mkdirs()
      file = file.copyTo(target, overwrite = true)
    }
    val contentUri = try {
      FileProvider.getUriForFile(activity, "${activity.packageName}.imagepicker.fileprovider", file)
    } catch (error: IllegalArgumentException) {
      throw IOException("This app's AndroidManifest.xml doesn't let its FileProvider serve cache/SMS.", error)
    }
    Shareable(contentUri, mimeType)
  }

  /** `smsto:` with the recipients, which Android's messaging apps split on `;`. */
  private fun smsIntent(recipients: List<String>): Intent =
    Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + recipients.joinToString(";") { Uri.encode(it) }))

  /** `ACTION_SEND` with the files; the recipients go in the `address` extra. */
  private fun sendIntent(recipients: List<String>, files: List<Shareable>): Intent {
    val intent = if (files.size == 1) {
      Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, files[0].uri)
    } else {
      Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(files.map { it.uri }))
    }
    intent.type = files.map { it.mimeType }.distinct().singleOrNull() ?: "*/*"
    if (recipients.isNotEmpty()) intent.putExtra("address", recipients.joinToString(";"))
    // The grant covers the ClipData's URIs, so the messaging app can read them.
    val clip = ClipData.newRawUri(null, files[0].uri)
    files.drop(1).forEach { clip.addItem(ClipData.Item(it.uri)) }
    intent.clipData = clip
    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    return intent
  }

  private fun failure(error: SMSError, message: String, uri: String? = null) = SMSResponse(null, error, message, uri)

  companion object : HybridSMSSpec.Companion {
    override fun constructor() = HybridSMS()
  }
}
