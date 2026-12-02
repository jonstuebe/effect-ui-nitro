package com.margelo.nitro.app.reminders

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise

/**
 * Android has no system reminders store and no public API for one: Google
 * Tasks and Keep keep theirs to themselves, and Expo's reminders are iOS-only
 * too. Rather than fake reminders with calendar events, every method rejects
 * `[Unsupported]`, and `isAvailable` is false.
 */
class HybridReminders : HybridRemindersSpec() {
  override fun isAvailable(): Boolean = false

  override fun getPermission(): Promise<RemindersPermissionResponse> = unsupported()

  override fun requestPermission(): Promise<RemindersPermissionResponse> = unsupported()

  override fun getReminderLists(): Promise<Array<NativeReminderList>> = unsupported()

  override fun getDefaultReminderList(): Promise<NativeReminderList> = unsupported()

  override fun createReminderList(list: NewReminderList): Promise<NativeReminderList> = unsupported()

  override fun deleteReminderList(id: String): Promise<Unit> = unsupported()

  override fun getReminders(query: ReminderQuery): Promise<Array<NativeReminder>> = unsupported()

  override fun getReminder(id: String): Promise<NativeReminder> = unsupported()

  override fun createReminder(details: ReminderDetails): Promise<NativeReminder> = unsupported()

  override fun updateReminder(id: String, details: ReminderDetails): Promise<NativeReminder> = unsupported()

  override fun deleteReminder(id: String): Promise<Unit> = unsupported()

  override fun addChangeListener(listener: Callback<() -> Unit>): RemindersListenerSubscription =
    throw failure()

  private fun <T> unsupported(): Promise<T> = Promise.rejected(failure())

  private fun failure() = UnsupportedOperationException("[Unsupported] Android has no system reminders store.")

  companion object : HybridRemindersSpec.Companion {
    override fun constructor() = HybridReminders()
  }
}
