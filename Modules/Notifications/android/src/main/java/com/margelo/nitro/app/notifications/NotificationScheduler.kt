package com.margelo.nitro.app.notifications

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.core.app.AlarmManagerCompat
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.Lifecycle
import com.margelo.nitro.renderer.AndroidHost
import java.util.Calendar
import java.util.UUID

/**
 * Posts notifications and arms their alarms, as expo-notifications'
 * scheduling delegate does: the request goes in [NotificationStore], an
 * AlarmManager alarm wakes [NotificationReceiver] at `fireAt`, and the
 * receiver posts it (and re-arms a daily one).
 */
internal object NotificationScheduler {
  private const val TAG = "Notifications"
  const val DEFAULT_CHANNEL = "default"
  const val ACTION_FIRE = "app.notifications.FIRE"
  const val ACTION_RESPONSE = "app.notifications.RESPONSE"
  const val ACTION_DISMISSED = "app.notifications.DISMISSED"
  const val EXTRA_IDENTIFIER = "app.notifications.identifier"
  const val EXTRA_CONTENT = "app.notifications.content"
  const val EXTRA_DATE = "app.notifications.date"

  // Our own group and summary: without them Android bundles two or more
  // notifications under an autogroup summary that opens the plain launch
  // intent, so a tap on the bundle lost the notification.
  private const val GROUP = "app.notifications"
  private const val SUMMARY_TAG = "app.notifications.summary"
  private const val SUMMARY_ID = 1

  fun schedule(context: Context, request: NotificationRequest): String {
    val identifier = request.identifier ?: UUID.randomUUID().toString()
    val channel = request.channelId
    if (channel != null && channel != DEFAULT_CHANNEL &&
      NotificationManagerCompat.from(context).getNotificationChannel(channel) == null
    ) {
      throw IllegalArgumentException("There's no notification channel \"$channel\". Create it with setNotificationChannel first.")
    }
    val trigger = request.trigger
    // Validate before replacing anything with the same identifier.
    val fireAt = trigger?.let(::firstFireTime)
    cancel(context, identifier)
    val stored = request.copy(identifier = identifier)
    if (fireAt == null) {
      deliver(context, stored)
    } else {
      NotificationStore(context).save(NotificationStore.Entry(stored, fireAt))
      arm(context, identifier, fireAt)
    }
    return identifier
  }

  fun cancel(context: Context, identifier: String) {
    context.getSystemService(AlarmManager::class.java).cancel(alarmIntent(context, identifier))
    NotificationStore(context).remove(identifier)
  }

  fun cancelAll(context: Context) {
    val alarms = context.getSystemService(AlarmManager::class.java)
    for (identifier in NotificationStore(context).removeAll()) alarms.cancel(alarmIntent(context, identifier))
  }

  /** The alarm fired: post it, then re-arm it if it's daily. */
  fun fire(context: Context, identifier: String) {
    val store = NotificationStore(context)
    val entry = store.get(identifier) ?: return
    try {
      deliver(context, entry.request)
    } catch (error: RuntimeException) {
      // A receiver that throws kills the process; drop this one and still re-arm.
      Log.e(TAG, "Couldn't post scheduled notification $identifier", error)
    }
    val trigger = entry.request.trigger
    if (trigger?.type == TriggerType.DAILY) {
      val next = nextDaily(trigger)
      store.save(entry.copy(fireAt = next))
      arm(context, identifier, next)
    } else {
      store.remove(identifier)
    }
  }

  /**
   * Re-arms every stored alarm. Alarms don't survive a reboot, an app
   * update or a force stop. One that came due meanwhile fires at once; a
   * daily one moves to its next time.
   */
  fun rearmAll(context: Context) {
    val store = NotificationStore(context)
    val now = System.currentTimeMillis()
    for (entry in store.all()) {
      val trigger = entry.request.trigger
      val fireAt = if (trigger?.type == TriggerType.DAILY && entry.fireAt < now) nextDaily(trigger) else entry.fireAt
      if (fireAt != entry.fireAt) store.save(entry.copy(fireAt = fireAt))
      arm(context, entry.request.identifier!!, fireAt)
    }
  }

  fun ensureDefaultChannel(context: Context) {
    val manager = NotificationManagerCompat.from(context)
    if (manager.getNotificationChannel(DEFAULT_CHANNEL) != null) return
    // High, so it shows as a heads-up banner, as Expo's fallback channel does.
    manager.createNotificationChannel(
      NotificationChannelCompat.Builder(DEFAULT_CHANNEL, NotificationManagerCompat.IMPORTANCE_HIGH).setName("Default").build()
    )
  }

  @SuppressLint("MissingPermission")
  private fun deliver(context: Context, request: NotificationRequest) {
    val identifier = request.identifier!!
    val content = request.content
    val date = System.currentTimeMillis()
    val foreground = isForeground()
    val presentation = NotificationEvents.presentation
    // In the foreground, the app decides, as iOS's willPresent does.
    if (!foreground || presentation.show) {
      ensureDefaultChannel(context)
      val builder = NotificationCompat.Builder(context, request.channelId ?: DEFAULT_CHANNEL)
        .setSmallIcon(NotificationIcon.resolve(context))
        .setContentTitle(content.title)
        .setContentText(content.body)
        .setAutoCancel(true)
        .setWhen(date)
        .setSilent(!content.sound || (foreground && !presentation.sound))
        .setContentIntent(responseIntent(context, identifier, content, date))
        .setDeleteIntent(dismissIntent(context, identifier))
        .setGroup(GROUP)
      content.badge?.let { builder.setNumber(it.toInt()) }
      content.body?.let { builder.setStyle(NotificationCompat.BigTextStyle().bigText(it)) }
      val manager = NotificationManagerCompat.from(context)
      // Without the permission Android drops it; the app still hears it arrive.
      if (manager.areNotificationsEnabled()) {
        manager.notify(identifier, 0, builder.build())
        refreshSummary(context)
      }
    }
    // Only while the app is on screen, as iOS's willPresent: in the background
    // the process may be alive, but the notification only reaches the shade.
    if (foreground) NotificationEvents.emitReceived(DeliveredNotification(identifier, content, date.toDouble()))
  }

  /**
   * Posts the group's summary for the notifications still showing, or
   * removes it when none are. Its tap is the newest one's tap, so it opens
   * the app reporting that notification. [excluding] is one just tapped or
   * dismissed, which may not have left the shade yet.
   */
  @SuppressLint("MissingPermission")
  fun refreshSummary(context: Context, excluding: String? = null) {
    val manager = NotificationManagerCompat.from(context)
    val children = context.getSystemService(NotificationManager::class.java).activeNotifications
      .filter {
        it.notification.group == GROUP && it.tag != excluding &&
          it.notification.flags and Notification.FLAG_GROUP_SUMMARY == 0
      }
      .sortedByDescending { it.postTime }
    val latest = children.firstOrNull()
    if (latest == null) {
      manager.cancel(SUMMARY_TAG, SUMMARY_ID)
      return
    }
    if (!manager.areNotificationsEnabled()) return
    val extras = latest.notification.extras
    val lines = NotificationCompat.InboxStyle()
    for (child in children) child.notification.extras.getCharSequence(Notification.EXTRA_TITLE)?.let(lines::addLine)
    val summary = NotificationCompat.Builder(context, latest.notification.channelId ?: DEFAULT_CHANNEL)
      .setSmallIcon(NotificationIcon.resolve(context))
      .setContentTitle(extras.getCharSequence(Notification.EXTRA_TITLE))
      .setContentText(extras.getCharSequence(Notification.EXTRA_TEXT))
      .setStyle(lines)
      .setNumber(children.size)
      .setWhen(latest.notification.`when`)
      .setGroup(GROUP)
      .setGroupSummary(true)
      // The children alert; updating the summary stays quiet.
      .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
      .setOnlyAlertOnce(true)
      // No auto-cancel: cancelling a summary cancels all its children, and a
      // tap opens only the newest one. [tapped] removes that one instead.
      .setContentIntent(latest.notification.contentIntent)
      .build()
    manager.notify(SUMMARY_TAG, SUMMARY_ID, summary)
  }

  private fun isForeground(): Boolean = try {
    AndroidHost.activity.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
  } catch (_: IllegalStateException) {
    false // No Activity: the alarm started the process, or the app is closed.
  }

  private fun arm(context: Context, identifier: String, fireAt: Long) {
    val alarms = context.getSystemService(AlarmManager::class.java)
    val operation = alarmIntent(context, identifier)
    // Exact alarms need SCHEDULE_EXACT_ALARM, which Android 14 doesn't grant
    // by default; without it the alarm may come a little late.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
      AlarmManagerCompat.setExactAndAllowWhileIdle(alarms, AlarmManager.RTC_WAKEUP, fireAt, operation)
    } else {
      AlarmManagerCompat.setAndAllowWhileIdle(alarms, AlarmManager.RTC_WAKEUP, fireAt, operation)
    }
  }

  // The identifier is the data URI, so each notification has its own alarm
  // and cancelling finds it again.
  private fun alarmIntent(context: Context, identifier: String): PendingIntent =
    PendingIntent.getBroadcast(
      context,
      0,
      Intent(context, NotificationReceiver::class.java)
        .setAction(ACTION_FIRE)
        .setData(Uri.fromParts("app-notification", identifier, null)),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )

  /**
   * Opens the app's launcher Activity with the notification. Its own action
   * makes the singleTask Activity receive it through onNewIntent, where a
   * plain launcher intent would only bring the task forward.
   */
  private fun responseIntent(context: Context, identifier: String, content: NotificationContent, date: Long): PendingIntent? {
    val component = context.packageManager.getLaunchIntentForPackage(context.packageName)?.component ?: return null
    val intent = Intent(ACTION_RESPONSE)
      .setComponent(component)
      .setData(Uri.fromParts("app-notification", identifier, null))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      .putExtra(EXTRA_IDENTIFIER, identifier)
      .putExtra(EXTRA_CONTENT, NotificationStore.encodeContent(content).toString())
      .putExtra(EXTRA_DATE, date.toDouble())
    return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  // Tells the receiver a notification was swiped away, to update the summary.
  private fun dismissIntent(context: Context, identifier: String): PendingIntent =
    PendingIntent.getBroadcast(
      context,
      0,
      Intent(context, NotificationReceiver::class.java)
        .setAction(ACTION_DISMISSED)
        .setData(Uri.fromParts("app-notification", identifier, null)),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )

  /**
   * [response], and removes the tapped notification. A tap on the summary
   * carries the newest one's intent but cancels nothing, so this cancels
   * that one, leaving the others as iOS does, and rebuilds the summary.
   */
  fun tapped(context: Context, intent: Intent?): NotificationResponse? =
    response(intent)?.also {
      val identifier = it.notification.identifier
      NotificationManagerCompat.from(context).cancel(identifier, 0)
      refreshSummary(context, identifier)
    }

  /** The tap's intent as a response, or null for any other intent. */
  fun response(intent: Intent?): NotificationResponse? {
    if (intent?.action != ACTION_RESPONSE) return null
    val identifier = intent.getStringExtra(EXTRA_IDENTIFIER) ?: return null
    val content = try {
      NotificationStore.decodeContent(org.json.JSONObject(intent.getStringExtra(EXTRA_CONTENT) ?: return null))
    } catch (_: org.json.JSONException) {
      return null
    }
    return NotificationResponse(DeliveredNotification(identifier, content, intent.getDoubleExtra(EXTRA_DATE, 0.0)), "default")
  }

  private fun firstFireTime(trigger: NotificationTrigger): Long {
    val now = System.currentTimeMillis()
    return when (trigger.type) {
      TriggerType.SECONDS -> {
        val seconds = trigger.seconds
        require(seconds != null && seconds > 0) { "A seconds trigger needs seconds above 0." }
        now + (seconds * 1000).toLong()
      }
      TriggerType.DATE -> {
        val date = requireNotNull(trigger.date) { "A date trigger needs a date." }
        require(date > now) { "That date has passed: ${java.time.Instant.ofEpochMilli(date.toLong())}." }
        date.toLong()
      }
      TriggerType.DAILY -> nextDaily(trigger)
    }
  }

  private fun nextDaily(trigger: NotificationTrigger): Long {
    val hour = trigger.hour
    val minute = trigger.minute
    require(
      hour != null && minute != null && hour in 0.0..23.0 && minute in 0.0..59.0 &&
        hour % 1.0 == 0.0 && minute % 1.0 == 0.0
    ) { "A daily trigger needs a whole hour from 0 to 23 and minute from 0 to 59." }
    val next = Calendar.getInstance().apply {
      set(Calendar.HOUR_OF_DAY, hour.toInt())
      set(Calendar.MINUTE, minute.toInt())
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
    }
    if (next.timeInMillis <= System.currentTimeMillis()) next.add(Calendar.DAY_OF_YEAR, 1)
    return next.timeInMillis
  }
}
