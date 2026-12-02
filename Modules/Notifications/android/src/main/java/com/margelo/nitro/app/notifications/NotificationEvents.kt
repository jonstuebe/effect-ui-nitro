package com.margelo.nitro.app.notifications

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callAndForget

/**
 * The process-wide foreground presentation and listeners. The alarm
 * receiver delivers notifications without JavaScript, so this lives outside
 * `HybridNotifications`; listeners only exist while JavaScript has them.
 * Everything runs on the main Looper: receivers, intents and Nitro calls.
 */
internal object NotificationEvents {
  @Volatile
  var presentation = ForegroundPresentation(show = false, sound = false, badge = false)

  @Volatile
  var lastResponse: NotificationResponse? = null
    private set

  private val received = mutableSetOf<Callback<(DeliveredNotification) -> Unit>>()
  private val responses = mutableSetOf<Callback<(NotificationResponse) -> Unit>>()

  fun addReceived(listener: Callback<(DeliveredNotification) -> Unit>): () -> Unit {
    synchronized(received) { received.add(listener) }
    return { synchronized(received) { received.remove(listener) } }
  }

  fun addResponse(listener: Callback<(NotificationResponse) -> Unit>): () -> Unit {
    synchronized(responses) { responses.add(listener) }
    return { synchronized(responses) { responses.remove(listener) } }
  }

  /**
   * Drops every listener. A new JavaScript runtime (a reload) creates a new
   * `HybridNotifications`, and the old runtime's callbacks must not be called.
   */
  fun removeAllListeners() {
    synchronized(received) { received.clear() }
    synchronized(responses) { responses.clear() }
  }

  fun emitReceived(notification: DeliveredNotification) {
    val current = synchronized(received) { received.toList() }
    for (listener in current) listener.callAndForget(notification)
  }

  fun emitResponse(response: NotificationResponse) {
    lastResponse = response
    val current = synchronized(responses) { responses.toList() }
    for (listener in current) listener.callAndForget(response)
  }
}
