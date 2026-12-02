package com.margelo.nitro.app.sensors

import android.app.Activity
import android.app.Application
import android.os.Bundle

/**
 * Whether any of the app's activities is started, so sensors can pause in
 * the background. Starts at one: listeners are added from the activity
 * that's running when watching begins, whose onStart has already passed.
 */
internal object AppForeground {
  fun interface Observer {
    fun onForegroundChanged(isForeground: Boolean)
  }

  private val observers = mutableSetOf<Observer>()
  private var startedActivities = 1
  private var isWatching = false

  fun watch(application: Application) = synchronized(this) {
    if (isWatching) return@synchronized
    isWatching = true
    application.registerActivityLifecycleCallbacks(callbacks)
  }

  fun add(observer: Observer) = synchronized(this) { observers.add(observer) }

  fun remove(observer: Observer) = synchronized(this) { observers.remove(observer) }

  private fun changeStarted(by: Int) {
    val (changed, current) = synchronized(this) {
      val wasForeground = startedActivities > 0
      startedActivities = maxOf(0, startedActivities + by)
      val isForeground = startedActivities > 0
      Pair(if (isForeground != wasForeground) isForeground else null, observers.toList())
    }
    if (changed != null) for (observer in current) observer.onForegroundChanged(changed)
  }

  private val callbacks = object : Application.ActivityLifecycleCallbacks {
    override fun onActivityStarted(activity: Activity) = changeStarted(1)
    override fun onActivityStopped(activity: Activity) = changeStarted(-1)
    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
    override fun onActivityResumed(activity: Activity) = Unit
    override fun onActivityPaused(activity: Activity) = Unit
    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
    override fun onActivityDestroyed(activity: Activity) = Unit
  }
}
