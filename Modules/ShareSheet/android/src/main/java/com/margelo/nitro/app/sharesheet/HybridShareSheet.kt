package com.margelo.nitro.app.sharesheet

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost

/**
 * The system share sheet: an `ACTION_SEND` chooser. Calls arrive on the main
 * Looper, like the rest of the app's Android UI code.
 *
 * Android doesn't say whether anything was sent, only which app was picked,
 * through the chooser's IntentSender. The promise resolves when the app's
 * Activity resumes after the chooser, or the app picked from it, closes.
 */
class HybridShareSheet : HybridShareSheetSpec() {
  private var pending: Promise<ShareResult>? = null

  override fun share(content: ShareContent): Promise<ShareResult> {
    val text = listOfNotNull(content.text, content.url).filter { it.isNotEmpty() }.joinToString("\n")
    if (text.isEmpty()) return Promise.rejected(IllegalArgumentException("Give the share sheet some text or a URL to share."))
    if (pending != null) return Promise.rejected(IllegalStateException("A share sheet is already open."))
    val activity = try {
      AndroidHost.activity
    } catch (error: IllegalStateException) {
      return Promise.rejected(IllegalStateException("There's no screen to show the share sheet over.", error))
    }

    val send = Intent(Intent.ACTION_SEND).apply {
      type = "text/plain"
      putExtra(Intent.EXTRA_TEXT, text)
      content.subject?.let { putExtra(Intent.EXTRA_SUBJECT, it) }
    }

    // The chooser reports the picked app by sending this broadcast back to us.
    val action = "${activity.packageName}.SHARE_TARGET_CHOSEN"
    var target: String? = null
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        @Suppress("DEPRECATION")
        val component: ComponentName? = intent.getParcelableExtra(Intent.EXTRA_CHOSEN_COMPONENT)
        target = component?.packageName
      }
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      activity.registerReceiver(receiver, IntentFilter(action), Context.RECEIVER_NOT_EXPORTED)
    } else {
      activity.registerReceiver(receiver, IntentFilter(action))
    }
    // Mutable, because the chooser adds the picked component to it.
    // Addressed to this package, as Android 14 requires of a mutable one.
    val callback = PendingIntent.getBroadcast(
      activity,
      0,
      Intent(action).setPackage(activity.packageName),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
    )

    val promise = Promise<ShareResult>()
    pending = promise
    // Adding the observer replays the events up to RESUMED, so wait for a
    // pause first: the chooser covering the Activity.
    var paused = false
    val lifecycle = activity.lifecycle
    val observer = object : LifecycleEventObserver {
      override fun onStateChanged(source: androidx.lifecycle.LifecycleOwner, event: Lifecycle.Event) {
        when (event) {
          Lifecycle.Event.ON_PAUSE -> paused = true
          Lifecycle.Event.ON_RESUME, Lifecycle.Event.ON_DESTROY -> {
            if (event == Lifecycle.Event.ON_RESUME && !paused) return
            lifecycle.removeObserver(this)
            activity.unregisterReceiver(receiver)
            pending = null
            promise.resolve(ShareResult(target != null, target))
          }
          else -> {}
        }
      }
    }
    lifecycle.addObserver(observer)

    try {
      activity.startActivity(Intent.createChooser(send, content.subject, callback.intentSender))
    } catch (error: RuntimeException) {
      lifecycle.removeObserver(observer)
      activity.unregisterReceiver(receiver)
      pending = null
      promise.reject(error)
    }
    return promise
  }

  companion object : HybridShareSheetSpec.Companion {
    override fun constructor() = HybridShareSheet()
  }
}
