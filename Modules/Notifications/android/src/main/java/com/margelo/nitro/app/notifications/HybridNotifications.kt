package com.margelo.nitro.app.notifications

import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.util.Consumer
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.resolved
import com.margelo.nitro.renderer.ActivityAttachment
import com.margelo.nitro.renderer.AndroidHost

/**
 * Local notifications: NotificationManager posts, AlarmManager schedules
 * (see [NotificationScheduler]). Calls arrive on the main Looper.
 *
 * A tap opens the app's Activity with the notification in its intent: the
 * launch intent when it starts the app, `onNewIntent` when it's running.
 * Both are read here, so the app's Activity needs no code.
 */
class HybridNotifications : HybridNotificationsSpec(), ActivityAttachment {
  // Read lazily: AndroidHost.context throws until the Activity attaches.
  private val context: Context get() = AndroidHost.context.applicationContext
  private var attached: FragmentActivity? = null
  private val onNewIntent = Consumer<Intent> { intent -> NotificationScheduler.tapped(context, intent)?.let(NotificationEvents::emitResponse) }

  init {
    // JavaScript makes one of these per runtime; listeners from a previous one are stale.
    NotificationEvents.removeAllListeners()
    AndroidHost.register(this)
    try {
      onActivityAttached(AndroidHost.activity)
    } catch (_: IllegalStateException) {
      // Not attached yet; AndroidHost calls onActivityAttached when it is.
    }
  }

  override fun onActivityAttached(activity: FragmentActivity) {
    if (attached === activity) return
    attached?.removeOnNewIntentListener(onNewIntent)
    attached = activity
    activity.addOnNewIntentListener(onNewIntent)
    // The tap that launched the app. Clear the action so it's reported once.
    NotificationScheduler.tapped(activity.applicationContext, activity.intent)?.let {
      activity.intent.action = Intent.ACTION_MAIN
      NotificationEvents.emitResponse(it)
    }
    // A force stop clears alarms without telling us; put them back.
    NotificationScheduler.rearmAll(activity.applicationContext)
  }

  override fun onActivityDetached() {
    attached?.removeOnNewIntentListener(onNewIntent)
    attached = null
  }

  override fun scheduleNotification(request: NotificationRequest): Promise<String> = attempt {
    NotificationScheduler.schedule(context, request)
  }

  override fun cancelScheduledNotification(identifier: String): Promise<Unit> = attempt {
    NotificationScheduler.cancel(context, identifier)
  }

  override fun cancelAllScheduledNotifications(): Promise<Unit> = attempt {
    NotificationScheduler.cancelAll(context)
  }

  override fun getAllScheduledNotifications(): Promise<Array<NotificationRequest>> = attempt {
    NotificationStore(context).all().sortedBy { it.fireAt }.map { it.request }.toTypedArray()
  }

  override fun dismissAllNotifications(): Promise<Unit> = attempt {
    NotificationManagerCompat.from(context).cancelAll()
  }

  override fun setForegroundPresentation(presentation: ForegroundPresentation) {
    NotificationEvents.presentation = presentation
  }

  override fun addReceivedListener(listener: Callback<(notification: DeliveredNotification) -> Unit>): ListenerSubscription {
    val stop = NotificationEvents.addReceived(listener)
    val remove: Callback<() -> Unit> = Callback.native {
      stop()
      Unit
    }
    return ListenerSubscription(remove)
  }

  override fun addResponseListener(listener: Callback<(response: NotificationResponse) -> Unit>): ListenerSubscription {
    val stop = NotificationEvents.addResponse(listener)
    val remove: Callback<() -> Unit> = Callback.native {
      stop()
      Unit
    }
    return ListenerSubscription(remove)
  }

  override fun getLastNotificationResponse(): Promise<NotificationResponse?> =
    Promise.resolved(NotificationEvents.lastResponse)

  // Android has no app badge count: launchers show a dot while the app has
  // notifications, and some show the `badge` number set on one.
  override fun getBadgeCount(): Promise<Double> = Promise.rejected(noBadge())

  override fun setBadgeCount(count: Double): Promise<Unit> = Promise.rejected(noBadge())

  private fun noBadge() = UnsupportedOperationException(
    "Android has no app badge count. Launchers show a dot for unread notifications; set a notification's badge for those that show a number."
  )

  override fun setNotificationChannel(channel: NotificationChannel): Promise<Unit> = attempt {
    require(channel.id.isNotEmpty() && channel.name.isNotEmpty()) { "A channel needs an id and a name." }
    // Android keeps a channel's importance once created; only the person can change it.
    NotificationManagerCompat.from(context).createNotificationChannel(
      NotificationChannelCompat.Builder(channel.id, channel.importance.android())
        .setName(channel.name)
        .setDescription(channel.description)
        .build()
    )
  }

  override fun deleteNotificationChannel(id: String): Promise<Unit> = attempt {
    NotificationManagerCompat.from(context).deleteNotificationChannel(id)
  }

  override fun getNotificationChannels(): Promise<Array<NotificationChannel>> = attempt {
    NotificationScheduler.ensureDefaultChannel(context)
    NotificationManagerCompat.from(context).notificationChannelsCompat.map {
      NotificationChannel(it.id, it.name?.toString() ?: it.id, importance(it.importance), it.description)
    }.toTypedArray()
  }

  private fun <T> attempt(run: () -> T): Promise<T> = try {
    Promise.resolved(run())
  } catch (error: RuntimeException) {
    Promise.rejected(error)
  }

  private fun ChannelImportance.android() = when (this) {
    ChannelImportance.MIN -> NotificationManagerCompat.IMPORTANCE_MIN
    ChannelImportance.LOW -> NotificationManagerCompat.IMPORTANCE_LOW
    ChannelImportance.DEFAULT -> NotificationManagerCompat.IMPORTANCE_DEFAULT
    ChannelImportance.HIGH -> NotificationManagerCompat.IMPORTANCE_HIGH
    ChannelImportance.MAX -> NotificationManagerCompat.IMPORTANCE_MAX
  }

  private fun importance(value: Int) = when {
    value >= NotificationManagerCompat.IMPORTANCE_MAX -> ChannelImportance.MAX
    value >= NotificationManagerCompat.IMPORTANCE_HIGH -> ChannelImportance.HIGH
    value >= NotificationManagerCompat.IMPORTANCE_DEFAULT -> ChannelImportance.DEFAULT
    value >= NotificationManagerCompat.IMPORTANCE_LOW -> ChannelImportance.LOW
    else -> ChannelImportance.MIN
  }

  companion object : HybridNotificationsSpec.Companion {
    override fun constructor() = HybridNotifications()
  }
}
