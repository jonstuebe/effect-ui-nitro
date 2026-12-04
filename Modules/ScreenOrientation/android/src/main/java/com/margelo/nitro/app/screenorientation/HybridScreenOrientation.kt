package com.margelo.nitro.app.screenorientation

import android.content.Context
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.hardware.display.DisplayManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Display
import android.view.Surface
import android.view.View
import android.view.ViewTreeObserver
import java.lang.ref.WeakReference
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.ActivityAttachment
import com.margelo.nitro.renderer.AndroidHost

/**
 * Reads, locks and watches the screen orientation. A port of
 * expo-screen-orientation's Android module: the lock is
 * `Activity.requestedOrientation`, and the orientation is the display's
 * rotation, turned into portrait/landscape by the display's natural shape.
 *
 * The manifest doesn't declare `configChanges`, so a rotation recreates the
 * Activity. NitroActivity keeps the JS runtime in a retained ViewModel, so the
 * app's state survives, and AndroidHost tells us when the new Activity
 * attaches. A 180° turn doesn't recreate it, so changes come from a
 * DisplayListener, which sees every rotation. Everything runs on the main Looper.
 */
class HybridScreenOrientation : HybridScreenOrientationSpec(), ActivityAttachment {
  private val main = Handler(Looper.getMainLooper())
  private val listeners = mutableMapOf<Any, Callback<(OrientationState) -> Unit>>()
  private var lastReported: OrientationState? = null
  private var displayManager: DisplayManager? = null

  // The Activity's window lays out once its new configuration is in force, so a lock that
  // turns the screen (a recreated Activity) and a 180° turn are both read again then.
  private var laidOut = WeakReference<View>(null)
  private val layoutListener = ViewTreeObserver.OnGlobalLayoutListener { report() }

  // After a lock or a recreated Activity, the display's rotation can trail the Activity's
  // configuration with no later callback, so it's read again until the two agree.
  private var settleDeadline = 0L
  private val settleCheck = Runnable { checkSettled() }

  private val displayListener = object : DisplayManager.DisplayListener {
    override fun onDisplayAdded(displayId: Int) {}

    override fun onDisplayRemoved(displayId: Int) {}

    override fun onDisplayChanged(displayId: Int) {
      if (displayId == Display.DEFAULT_DISPLAY) report()
    }
  }

  init {
    runOnMain {
      AndroidHost.register(this)
      // A JS reload drops the previous object, and Kotlin has no deinit to
      // undo its lock then. The new app starts unlocked, as on iOS.
      if (moduleLock != null) {
        activityOrNull()?.requestedOrientation = initialRequestedOrientation ?: ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        moduleLock = null
      }
    }
  }

  override fun getState(): Promise<OrientationState> = onMain { state() }

  override fun lock(lock: OrientationLock): Promise<Unit> = onMain {
    val value = platformValue(lock)
      ?: throw IllegalArgumentException("\"$lock\" can be read back but isn't a lock to apply.")
    val activity = activityOrNull() ?: throw IllegalStateException("There's no screen to lock.")
    if (!isSupported(lock, activity)) {
      throw IllegalStateException(
        "Android 16 ignores orientation locks on large screens for apps targeting it, so \"$lock\" can't hold here."
      )
    }
    // Registered again here: AndroidHost forgets attachments when its session clears.
    AndroidHost.register(this)
    if (moduleLock == null) initialRequestedOrientation = activity.requestedOrientation
    moduleLock = if (lock == OrientationLock.DEFAULT) null else lock
    // Turns the screen to an allowed orientation when the current one isn't; it recreates the Activity.
    activity.requestedOrientation = value
    report()
    settle()
  }

  override fun supportsLock(lock: OrientationLock): Promise<Boolean> = onMain {
    val activity = activityOrNull()
    platformValue(lock) != null && (activity == null || isSupported(lock, activity))
  }

  override fun addChangeListener(listener: Callback<(state: OrientationState) -> Unit>): ListenerSubscription {
    val key = Any()
    runOnMain {
      AndroidHost.register(this)
      listeners[key] = listener
      startWatchingDisplay()
    }
    return ListenerSubscription(Callback.native {
      runOnMain {
        listeners.remove(key)
        if (listeners.isEmpty()) {
          stopWatchingDisplay()
          main.removeCallbacks(settleCheck)
        }
      }
      Unit
    })
  }

  override fun onActivityAttached(activity: FragmentActivity) {
    // The requested orientation belongs to the Activity record, but set it again in case a new one starts without it.
    moduleLock?.let { lock -> platformValue(lock)?.let { activity.requestedOrientation = it } }
    if (listeners.isNotEmpty()) watchLayout(activity)
    report()
    settle()
  }

  override fun onActivityDetached() {}

  // Expo's mapping: Android's LANDSCAPE is the device turned counter-clockwise, Expo's (and iOS's) landscapeRight.
  private fun platformValue(lock: OrientationLock): Int? = when (lock) {
    OrientationLock.DEFAULT -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    OrientationLock.ALL -> ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR
    OrientationLock.PORTRAIT -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
    OrientationLock.PORTRAITUP -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
    OrientationLock.PORTRAITDOWN -> ActivityInfo.SCREEN_ORIENTATION_REVERSE_PORTRAIT
    OrientationLock.LANDSCAPE -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
    OrientationLock.LANDSCAPELEFT -> ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE
    OrientationLock.LANDSCAPERIGHT -> ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
    OrientationLock.OTHER, OrientationLock.UNKNOWN -> null
  }

  private fun lockFromPlatform(value: Int): OrientationLock = when (value) {
    ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED -> OrientationLock.DEFAULT
    ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR -> OrientationLock.ALL
    ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT -> OrientationLock.PORTRAIT
    ActivityInfo.SCREEN_ORIENTATION_PORTRAIT -> OrientationLock.PORTRAITUP
    ActivityInfo.SCREEN_ORIENTATION_REVERSE_PORTRAIT -> OrientationLock.PORTRAITDOWN
    ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE -> OrientationLock.LANDSCAPE
    ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE -> OrientationLock.LANDSCAPELEFT
    ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE -> OrientationLock.LANDSCAPERIGHT
    else -> OrientationLock.OTHER
  }

  /**
   * Android 16 ignores orientation requests on screens 600dp and wider for
   * apps targeting it; only the locks that allow everything still mean anything.
   */
  private fun isSupported(lock: OrientationLock, activity: FragmentActivity): Boolean {
    if (platformValue(lock) == null) return false
    val ignoresLocks = Build.VERSION.SDK_INT >= 36 &&
      activity.applicationInfo.targetSdkVersion >= 36 &&
      activity.resources.configuration.smallestScreenWidthDp >= 600
    return !ignoresLocks || lock == OrientationLock.DEFAULT || lock == OrientationLock.ALL
  }

  private fun state(): OrientationState {
    val lock = moduleLock ?: activityOrNull()?.let { lockFromPlatform(it.requestedOrientation) } ?: OrientationLock.DEFAULT
    return OrientationState(currentOrientation(), lock)
  }

  @Suppress("DEPRECATION")
  private fun currentOrientation(): Orientation {
    // The Activity's display reports the rotation the Activity is laid out in. The plain
    // display's rotation lags it while a lock turns the screen (Android rotates the app
    // first, then the display), which left the reported orientation stale.
    val activity = activityOrNull()
    val display = (if (Build.VERSION.SDK_INT >= 30) activity?.display else null)
      ?: activity?.windowManager?.defaultDisplay
      ?: displayManager()?.getDisplay(Display.DEFAULT_DISPLAY)
      ?: return Orientation.UNKNOWN
    // The mode's physical size is in the display's natural orientation: portrait on phones, landscape on some tablets.
    val mode = display.mode
    val naturalPortrait = mode.physicalHeight >= mode.physicalWidth
    return when (display.rotation) {
      Surface.ROTATION_0 -> if (naturalPortrait) Orientation.PORTRAITUP else Orientation.LANDSCAPERIGHT
      Surface.ROTATION_90 -> if (naturalPortrait) Orientation.LANDSCAPERIGHT else Orientation.PORTRAITDOWN
      Surface.ROTATION_180 -> if (naturalPortrait) Orientation.PORTRAITDOWN else Orientation.LANDSCAPELEFT
      Surface.ROTATION_270 -> if (naturalPortrait) Orientation.LANDSCAPELEFT else Orientation.PORTRAITUP
      else -> Orientation.UNKNOWN
    }
  }

  private fun watchLayout(activity: FragmentActivity) {
    // The decor's observer is swapped when it attaches, so the decor is kept, not the observer.
    val decor = activity.window.decorView
    if (laidOut.get() === decor) return
    unwatchLayout()
    decor.viewTreeObserver.addOnGlobalLayoutListener(layoutListener)
    laidOut = WeakReference(decor)
  }

  private fun unwatchLayout() {
    laidOut.get()?.viewTreeObserver?.takeIf { it.isAlive }?.removeOnGlobalLayoutListener(layoutListener)
    laidOut = WeakReference(null)
  }

  private fun startWatchingDisplay() {
    activityOrNull()?.let { watchLayout(it) }
    if (displayManager != null) return
    val manager = displayManager() ?: return
    manager.registerDisplayListener(displayListener, main)
    displayManager = manager
  }

  private fun stopWatchingDisplay() {
    unwatchLayout()
    displayManager?.unregisterDisplayListener(displayListener)
    displayManager = null
  }

  private fun displayManager(): DisplayManager? =
    displayManager ?: activityOrNull()?.applicationContext?.getSystemService(Context.DISPLAY_SERVICE) as? DisplayManager

  /** Sends the state to every listener when it differs from the last one sent, or always when [force]d. */
  private fun report(force: Boolean = false) {
    val current = state()
    if (current == lastReported && !force) return
    lastReported = current
    for (listener in listeners.values.toList()) listener.callAndForget(current)
  }

  private fun settle() {
    if (listeners.isEmpty()) return
    settleDeadline = SystemClock.uptimeMillis() + SETTLE_TIMEOUT_MS
    main.removeCallbacks(settleCheck)
    main.postDelayed(settleCheck, SETTLE_INTERVAL_MS)
  }

  private fun checkSettled() {
    if (listeners.isEmpty()) return
    val current = state()
    if (!isSettled(current) && SystemClock.uptimeMillis() < settleDeadline) {
      main.postDelayed(settleCheck, SETTLE_INTERVAL_MS)
      return
    }
    // Forced: while the Activity is recreated the runtime is paused, and callbacks queued
    // then (the lock-time state) are re-posted on resume, behind newer ones. This one runs
    // after the resume, so the last state JS receives is the current one.
    report(force = true)
  }

  /** Whether the rotation read matches the Activity's configuration and the lock in force. */
  private fun isSettled(current: OrientationState): Boolean {
    val orientation = current.orientation
    if (orientation == Orientation.UNKNOWN) return false
    val portrait = orientation == Orientation.PORTRAITUP || orientation == Orientation.PORTRAITDOWN
    val activity = activityOrNull() ?: return false
    // A window in multi-window mode can be portrait on a landscape display, so only full screen is compared.
    if (!activity.isInMultiWindowMode) {
      when (activity.resources.configuration.orientation) {
        Configuration.ORIENTATION_PORTRAIT -> if (!portrait) return false
        Configuration.ORIENTATION_LANDSCAPE -> if (portrait) return false
      }
    }
    return when (moduleLock) {
      null, OrientationLock.DEFAULT, OrientationLock.ALL, OrientationLock.OTHER, OrientationLock.UNKNOWN -> true
      OrientationLock.PORTRAIT -> portrait
      OrientationLock.LANDSCAPE -> !portrait
      OrientationLock.PORTRAITUP -> orientation == Orientation.PORTRAITUP
      OrientationLock.PORTRAITDOWN -> orientation == Orientation.PORTRAITDOWN
      OrientationLock.LANDSCAPELEFT -> orientation == Orientation.LANDSCAPELEFT
      OrientationLock.LANDSCAPERIGHT -> orientation == Orientation.LANDSCAPERIGHT
    }
  }

  private fun activityOrNull(): FragmentActivity? = try {
    AndroidHost.activity
  } catch (_: IllegalStateException) {
    null
  }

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

  companion object : HybridScreenOrientationSpec.Companion {
    /** The lock this module set, per process. `null` when unlocked. */
    private var moduleLock: OrientationLock? = null
    /** What the Activity asked for before the first lock, restored after a JS reload. */
    private var initialRequestedOrientation: Int? = null
    private const val SETTLE_INTERVAL_MS = 50L
    /** A rotation animates in well under this; a lock the device can't honour stops waiting here. */
    private const val SETTLE_TIMEOUT_MS = 3000L

    override fun constructor() = HybridScreenOrientation()
  }
}
