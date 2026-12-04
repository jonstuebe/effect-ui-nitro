package com.margelo.nitro.app.notifications

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * Declared in the app's AndroidManifest.xml. Receives this module's alarms,
 * swiped-away notifications, and the boot and app-update broadcasts that clear every alarm.
 */
class NotificationReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    // An exception here kills the app's process, so log it and drop the broadcast.
    try {
      when (intent.action) {
        NotificationScheduler.ACTION_FIRE ->
          intent.data?.schemeSpecificPart?.let { NotificationScheduler.fire(context, it) }
        NotificationScheduler.ACTION_DISMISSED ->
          NotificationScheduler.refreshSummary(context, intent.data?.schemeSpecificPart)
        Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED ->
          NotificationScheduler.rearmAll(context)
      }
    } catch (error: Exception) {
      Log.e("Notifications", "Couldn't handle ${intent.action}", error)
    }
  }
}
