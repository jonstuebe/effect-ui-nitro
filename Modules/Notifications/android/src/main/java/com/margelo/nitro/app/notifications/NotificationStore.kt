package com.margelo.nitro.app.notifications

import android.content.Context
import org.json.JSONObject

/**
 * Scheduled requests, kept in SharedPreferences as JSON: AlarmManager can't
 * list its alarms, and they're lost on reboot, so the receiver re-arms them
 * from here. `fireAt` is the next delivery, in milliseconds since 1970.
 */
internal class NotificationStore(context: Context) {
  data class Entry(val request: NotificationRequest, val fireAt: Long)

  private val prefs = context.getSharedPreferences("app.notifications.scheduled", Context.MODE_PRIVATE)

  fun all(): List<Entry> = prefs.all.values.mapNotNull { (it as? String)?.let(::decode) }

  fun get(identifier: String): Entry? = prefs.getString(identifier, null)?.let(::decode)

  fun save(entry: Entry) {
    prefs.edit().putString(entry.request.identifier!!, encode(entry)).apply()
  }

  fun remove(identifier: String) {
    prefs.edit().remove(identifier).apply()
  }

  fun removeAll(): Set<String> {
    val identifiers = prefs.all.keys.toSet()
    prefs.edit().clear().apply()
    return identifiers
  }

  companion object {
    fun encode(entry: Entry): String {
      val request = entry.request
      return JSONObject()
        .put("identifier", request.identifier)
        .put("content", encodeContent(request.content))
        .putOpt("channelId", request.channelId)
        .putOpt("trigger", request.trigger?.let { trigger ->
          JSONObject()
            .put("type", trigger.type.name)
            .putOpt("seconds", trigger.seconds)
            .putOpt("date", trigger.date)
            .putOpt("hour", trigger.hour)
            .putOpt("minute", trigger.minute)
        })
        .put("fireAt", entry.fireAt)
        .toString()
    }

    fun encodeContent(content: NotificationContent): JSONObject =
      JSONObject()
        .put("title", content.title)
        .putOpt("body", content.body)
        .putOpt("data", content.data)
        .put("sound", content.sound)
        .putOpt("badge", content.badge)

    fun decodeContent(json: JSONObject) = NotificationContent(
      json.getString("title"),
      json.optStringOrNull("body"),
      json.optStringOrNull("data"),
      json.optBoolean("sound", true),
      json.optDoubleOrNull("badge")
    )

    // A request written by an older build that no longer parses is dropped.
    private fun decode(text: String): Entry? = try {
      val json = JSONObject(text)
      val trigger = json.optJSONObject("trigger")?.let {
        NotificationTrigger(
          TriggerType.valueOf(it.getString("type")),
          it.optDoubleOrNull("seconds"),
          it.optDoubleOrNull("date"),
          it.optDoubleOrNull("hour"),
          it.optDoubleOrNull("minute")
        )
      }
      Entry(
        NotificationRequest(json.getString("identifier"), decodeContent(json.getJSONObject("content")), trigger, json.optStringOrNull("channelId")),
        json.getLong("fireAt")
      )
    } catch (_: Exception) {
      null
    }

    private fun JSONObject.optStringOrNull(name: String): String? = if (has(name) && !isNull(name)) getString(name) else null
    private fun JSONObject.optDoubleOrNull(name: String): Double? = if (has(name) && !isNull(name)) getDouble(name) else null
  }
}
