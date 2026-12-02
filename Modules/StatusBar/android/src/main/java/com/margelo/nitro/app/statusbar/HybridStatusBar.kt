package com.margelo.nitro.app.statusbar

import android.content.res.Configuration
import android.os.Handler
import android.os.Looper
import android.view.Window
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.fragment.app.DialogFragment
import androidx.fragment.app.Fragment
import androidx.fragment.app.FragmentActivity
import androidx.fragment.app.FragmentManager
import com.margelo.nitro.renderer.ActivityAttachment
import com.margelo.nitro.renderer.AndroidHost
import java.util.WeakHashMap

/**
 * The status bar, through `WindowInsetsControllerCompat`, as expo-status-bar
 * does on top of React Native's StatusBarModule. NitroActivity calls
 * `enableEdgeToEdge()`, so the bar is always transparent over the app's
 * content: the style is only the icons' color (`isAppearanceLightStatusBars`),
 * and hiding it changes the window insets, which nitro-ui's safe area follows.
 *
 * Android picks the show/hide animation itself, so `animation` is unused.
 *
 * A sheet is a BottomSheetDialog with its own window, which controls the
 * status bar while it's focused, so the appearance goes to every dialog
 * window too, and to each new one as it starts.
 *
 * The manifest doesn't declare `configChanges`, so a dark mode change or a
 * rotation recreates the Activity, and `enableEdgeToEdge()` resets the bar.
 * NitroActivity keeps the JS runtime, so the appearance is applied again
 * when AndroidHost attaches the new Activity. Everything runs on the main Looper.
 */
class HybridStatusBar : HybridStatusBarSpec(), ActivityAttachment {
  init {
    runOnMain {
      AndroidHost.register(this)
      // A JS reload starts a new app; it begins with the platform's status bar.
      if (current != null) {
        current = null
        activityOrNull()?.let(::applyToAll)
      }
    }
  }

  override fun apply(content: StatusBarContent, hidden: Boolean, animation: StatusBarAnimation) {
    current = Appearance(lightIcons = content == StatusBarContent.DARK, hidden = hidden)
    // Registered again here: AndroidHost forgets attachments when its session clears.
    AndroidHost.register(this)
    // Without an Activity yet, it's applied when one attaches.
    activityOrNull()?.let {
      watchDialogs(it)
      applyToAll(it)
    }
  }

  override fun reset(animation: StatusBarAnimation) {
    current = null
    activityOrNull()?.let(::applyToAll)
  }

  override fun onActivityAttached(activity: FragmentActivity) {
    watchDialogs(activity)
    if (current != null) applyToAll(activity)
  }

  override fun onActivityDetached() {}

  private data class Appearance(val lightIcons: Boolean, val hidden: Boolean)

  companion object : HybridStatusBarSpec.Companion {
    override fun constructor() = HybridStatusBar()

    /** The app's appearance, or null for the platform's. Kept across JS objects and Activities. */
    private var current: Appearance? = null
    private val watched = WeakHashMap<FragmentActivity, Unit>()
    private val main = Handler(Looper.getMainLooper())

    private fun runOnMain(block: () -> Unit) {
      if (Looper.myLooper() == Looper.getMainLooper()) block() else main.post(block)
    }

    private fun activityOrNull(): FragmentActivity? = try {
      AndroidHost.activity
    } catch (_: IllegalStateException) {
      null
    }

    private fun applyToAll(activity: FragmentActivity) {
      applyTo(activity.window, activity)
      for (window in dialogWindows(activity.supportFragmentManager)) applyTo(window, activity)
    }

    private fun applyTo(window: Window, activity: FragmentActivity) {
      val controller = WindowCompat.getInsetsController(window, window.decorView)
      val appearance = current
      // The platform's default is enableEdgeToEdge's: dark icons in light mode, light icons in dark mode.
      val night = (activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
      controller.isAppearanceLightStatusBars = appearance?.lightIcons ?: !night
      if (appearance?.hidden == true) {
        // A swipe from the top edge shows it for a moment, as in full-screen apps.
        controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.statusBars())
      } else {
        controller.show(WindowInsetsCompat.Type.statusBars())
      }
    }

    private fun dialogWindows(manager: FragmentManager): List<Window> = manager.fragments.flatMap { fragment ->
      val own = (fragment as? DialogFragment)?.dialog?.window
      listOfNotNull(own) + dialogWindows(fragment.childFragmentManager)
    }

    /** Applies the appearance to each sheet's window as it starts. */
    private fun watchDialogs(activity: FragmentActivity) {
      if (watched.containsKey(activity)) return
      watched[activity] = Unit
      activity.supportFragmentManager.registerFragmentLifecycleCallbacks(
        object : FragmentManager.FragmentLifecycleCallbacks() {
          override fun onFragmentStarted(manager: FragmentManager, fragment: Fragment) {
            val window = (fragment as? DialogFragment)?.dialog?.window ?: return
            if (current == null) return
            // After the dialog's own onStart, where Material sets up its edge-to-edge window.
            window.decorView.post { if (current != null) applyTo(window, activity) }
          }
        },
        true
      )
    }
  }
}
