package com.margelo.nitro.app.notifications

import android.content.Intent
import androidx.core.util.Consumer
import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

/**
 * Reads notification taps from the Activity's intents, from its onCreate on,
 * before JavaScript starts. A tap that launches the app arrives as the
 * Activity's intent, or, when the process died but its task kept the
 * Activity (`am kill`, low memory), as an onNewIntent delivered just after
 * onCreate. JavaScript reads either with getLastNotificationResponse.
 *
 * Runs from NitroActivity.onCreate (package.json's `nitroUI.android.activityInitializer`).
 */
object NotificationLaunch : NitroActivityInitializer {
  override fun onCreate(activity: NitroActivity) {
    val context = activity.applicationContext
    NotificationScheduler.tapped(context, activity.intent)?.let {
      // A recreated Activity keeps its intent; clear it so it's reported once.
      activity.intent.action = Intent.ACTION_MAIN
      NotificationEvents.emitResponse(it)
    }
    activity.addOnNewIntentListener(Consumer { intent ->
      NotificationScheduler.tapped(context, intent)?.let(NotificationEvents::emitResponse)
    })
    // A force stop clears alarms without telling us; put them back.
    NotificationScheduler.rearmAll(context)
  }
}
