package com.margelo.nitro.app.keepawake

import android.os.Handler
import android.os.Looper
import android.view.WindowManager
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.ActivityAttachment
import com.margelo.nitro.renderer.AndroidHost

/**
 * Keeps the screen awake with `FLAG_KEEP_SCREEN_ON` on the Activity's window.
 * A port of expo-keep-awake's Android module: a set of tags, and the flag is
 * set while any tag is active.
 *
 * The flag belongs to the window, so a recreated Activity (rotation, a theme
 * change) starts without it. AndroidHost tells us when one attaches, and we
 * set it again. The tags and the flag are only touched on the main Looper.
 */
class HybridKeepAwake : HybridKeepAwakeSpec(), ActivityAttachment {
  private val main = Handler(Looper.getMainLooper())
  private val tags = linkedSetOf<String>()
  private val listeners = mutableMapOf<Any, Callback<(KeepAwakeState) -> Unit>>()

  init {
    // A JS reload drops the previous object with its tags, and Kotlin has no
    // deinit to clear the flag then. A new one starts with none, so clear it.
    runOnMain { activityOrNull()?.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
  }

  override fun activate(tag: String): Promise<Unit> {
    if (tag.isEmpty()) return Promise.rejected(IllegalArgumentException("Give keep-awake a tag that isn't empty."))
    return onMain {
      val activity = currentActivity()
      // Registered on every activation: AndroidHost forgets attachments when its session clears.
      AndroidHost.register(this)
      if (tags.add(tag)) {
        activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        report()
      }
    }
  }

  override fun deactivate(tag: String): Promise<Unit> = onMain {
    if (!tags.remove(tag)) throw IllegalArgumentException("The keep-awake tag \"$tag\" isn't active.")
    if (tags.isEmpty()) activityOrNull()?.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    report()
  }

  override fun getState(): Promise<KeepAwakeState> = onMain { state() }

  override fun addChangeListener(listener: Callback<(state: KeepAwakeState) -> Unit>): ListenerSubscription {
    val key = Any()
    runOnMain { listeners[key] = listener }
    return ListenerSubscription(Callback.native {
      runOnMain { listeners.remove(key) }
      Unit
    })
  }

  override fun onActivityAttached(activity: FragmentActivity) {
    if (tags.isNotEmpty()) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
  }

  override fun onActivityDetached() {}

  private fun state(): KeepAwakeState {
    val flags = activityOrNull()?.window?.attributes?.flags ?: 0
    return KeepAwakeState(tags.toTypedArray(), flags and WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON != 0)
  }

  private fun report() {
    val current = state()
    for (listener in listeners.values.toList()) listener.callAndForget(current)
  }

  private fun activityOrNull(): FragmentActivity? = try {
    AndroidHost.activity
  } catch (_: IllegalStateException) {
    null
  }

  private fun currentActivity(): FragmentActivity =
    activityOrNull() ?: throw IllegalStateException("There's no screen to keep awake.")

  private fun isMain() = Looper.myLooper() == Looper.getMainLooper()

  // JS calls arrive on the main Looper in nitro-ui, so these usually run directly.
  private fun runOnMain(work: () -> Unit) {
    if (isMain()) work() else main.post(work)
  }

  private fun <T> onMain(work: () -> T): Promise<T> {
    val promise = Promise<T>()
    runOnMain {
      try {
        promise.resolve(work())
      } catch (error: Throwable) {
        promise.reject(error)
      }
    }
    return promise
  }

  companion object : HybridKeepAwakeSpec.Companion {
    override fun constructor() = HybridKeepAwake()
  }
}
