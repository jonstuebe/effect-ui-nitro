package com.margelo.nitro.app.mailcomposer

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.text.Html
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost
import java.io.File

/**
 * A mail app, after expo-mail-composer: `ACTION_SENDTO` with a `mailto:` URI
 * for plain mail, or `ACTION_SEND`/`ACTION_SEND_MULTIPLE` for attachments,
 * which `SENDTO` can't carry. Expo keeps that to mail apps with a `mailto:`
 * selector, but Android then also matches the SEND intent against the
 * selected (SENDTO) activity's filters, which mail apps' don't pass, so it
 * never resolves. Instead the SEND intent goes to the apps that handle both
 * `mailto:` and SEND. Calls arrive on the main Looper.
 *
 * Mail apps don't report whether anything was sent, so the promise resolves
 * `undetermined` when the app's Activity resumes after the mail app closes.
 */
class HybridMailComposer : HybridMailComposerSpec() {
  private var pending: Promise<MailResult>? = null

  override fun isAvailable(): Boolean =
    mailto().resolveActivity(AndroidHost.context.packageManager) != null

  override fun compose(options: MailOptions): Promise<MailResult> {
    if (pending != null) return Promise.rejected(IllegalStateException("[AlreadyComposing] A mail composer is already open."))
    val activity = try {
      AndroidHost.activity
    } catch (error: IllegalStateException) {
      return Promise.rejected(IllegalStateException("[Failed] There's no screen to open the mail app from.", error))
    }
    val attachments = try {
      options.attachments.orEmpty().map { contentUri(activity, it) }
    } catch (error: IllegalArgumentException) {
      return Promise.rejected(error)
    }
    if (mailto().resolveActivity(activity.packageManager) == null) {
      return Promise.rejected(IllegalStateException("[NotAvailable] No app on this device sends mail."))
    }

    val intent = if (attachments.isEmpty()) {
      mailto().withMessage(options)
    } else {
      val send = when (attachments.size) {
        1 -> Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, attachments[0].uri)
        else -> Intent(Intent.ACTION_SEND_MULTIPLE)
          .putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(attachments.map { it.uri }))
      }.apply {
        type = attachments.map { it.mimeType }.distinct().singleOrNull() ?: "*/*"
        // The grant travels with the ClipData; EXTRA_STREAM alone isn't enough for ACTION_SEND_MULTIPLE.
        clipData = ClipData.newRawUri(null, attachments[0].uri).also { clip ->
          attachments.drop(1).forEach { clip.addItem(ClipData.Item(it.uri)) }
        }
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }.withMessage(options)
      toMailApps(activity, send)
        ?: return Promise.rejected(IllegalStateException("[NotAvailable] No mail app on this device takes attachments."))
    }

    val promise = Promise<MailResult>()
    pending = promise
    // Adding the observer replays the events up to RESUMED, so wait for a
    // pause first: the mail app covering the Activity.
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
            promise.resolve(MailResult(MailStatus.UNDETERMINED))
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
      promise.reject(IllegalStateException("[NotAvailable] No app on this device sends mail.", error))
    } catch (error: RuntimeException) {
      lifecycle.removeObserver(observer)
      pending = null
      promise.reject(IllegalStateException("[Failed] ${error.message}", error))
    }
    return promise
  }

  private class Attachment(val uri: Uri, val mimeType: String)

  /**
   * A content:// URI the mail app can read, through MailComposerFileProvider.
   * Its paths cover the app's files and cache directories, where the
   * FileSystem module's document and cache directories are.
   */
  private fun contentUri(context: Context, uri: String): Attachment {
    val parsed = Uri.parse(uri)
    val path = parsed.path
    if (parsed.scheme != "file" || path == null) throw IllegalArgumentException("[BadAttachment] \"$uri\" isn't a file:// URI.")
    val file = File(path)
    if (!file.isFile) throw IllegalArgumentException("[BadAttachment] There's no file at $uri.")
    if (!file.canRead()) throw IllegalArgumentException("[BadAttachment] Couldn't read $uri.")
    val contentUri = try {
      FileProvider.getUriForFile(context, "${context.packageName}.mailcomposer.fileprovider", file)
    } catch (error: IllegalArgumentException) {
      throw IllegalArgumentException("[BadAttachment] $uri is outside the app's document and cache directories.", error)
    }
    val mimeType = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase())
      ?: "application/octet-stream"
    return Attachment(contentUri, mimeType)
  }

  private fun Intent.withMessage(options: MailOptions): Intent = apply {
    options.recipients?.let { putExtra(Intent.EXTRA_EMAIL, it) }
    options.ccRecipients?.let { putExtra(Intent.EXTRA_CC, it) }
    options.bccRecipients?.let { putExtra(Intent.EXTRA_BCC, it) }
    options.subject?.let { putExtra(Intent.EXTRA_SUBJECT, it) }
    options.body?.let { body ->
      if (options.isHtml == true) {
        // Styled text for apps that read EXTRA_TEXT, the markup for those that read EXTRA_HTML_TEXT.
        putExtra(Intent.EXTRA_TEXT, Html.fromHtml(body, Html.FROM_HTML_MODE_COMPACT))
        putExtra(Intent.EXTRA_HTML_TEXT, body)
      } else {
        putExtra(Intent.EXTRA_TEXT, body)
      }
    }
  }

  /**
   * [send] limited to mail apps: the SEND handlers whose package also
   * handles `mailto:`. One app gets it directly; several get a chooser with
   * every other SEND handler (messengers, Drive, ...) left out. Null when no
   * mail app takes it.
   */
  private fun toMailApps(context: Context, send: Intent): Intent? {
    val packageManager = context.packageManager
    val mailPackages = packageManager.queryIntentActivities(mailto(), 0).map { it.activityInfo.packageName }.toSet()
    val handlers = packageManager.queryIntentActivities(send, 0).map { it.activityInfo }
    val mail = handlers.filter { it.packageName in mailPackages }
    if (mail.isEmpty()) return null
    if (mail.size == 1) return send.setComponent(ComponentName(mail[0].packageName, mail[0].name))
    val others = handlers.filter { it.packageName !in mailPackages }.map { ComponentName(it.packageName, it.name) }
    // createChooser carries the ClipData and read grant over to the chosen app.
    return Intent.createChooser(send, null).putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, others.toTypedArray())
  }

  private fun mailto() = Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:"))

  companion object : HybridMailComposerSpec.Companion {
    override fun constructor() = HybridMailComposer()
  }
}
