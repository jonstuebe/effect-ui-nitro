package com.margelo.nitro.app.navigationsheet

import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.WindowManager
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.doOnNextLayout
import com.google.android.material.bottomsheet.BottomSheetBehavior
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.google.android.material.bottomsheet.BottomSheetDialogFragment
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.ErrorSource
import com.margelo.nitro.core.GlobalErrorHandler
import com.margelo.nitro.core.callOnUI
import com.margelo.nitro.renderer.HybridViewController
import com.margelo.nitro.renderer.HybridViewControllerSpec
import java.lang.ref.WeakReference
import kotlin.math.abs
import kotlin.math.min

/**
 * The sheet options nitro-ui-navigation's screen doesn't have, for one modal screen.
 * nitro-ui-navigation shows each modal screen in a Material bottom sheet dialog and sets
 * its fraction heights, grabber and corners; this follows that sheet and sets the rest,
 * replacing its heights when they aren't all fractions.
 */
class HybridNavigationSheet : HybridNavigationSheetSpec() {
  private var controller: HybridViewController? = null
  private var configuration: SheetConfiguration? = null
  private var onDetentChange: Callback<(Double) -> Unit>? = null
  private var onDismissAttempt: Callback<() -> Unit>? = null

  /** The dialog the callbacks below are hooked into; a reopened sheet is a new dialog. */
  private var hooked = WeakReference<BottomSheetDialog>(null)
  private var back: OnBackPressedCallback? = null
  private var detentCount = 0
  private var undimmed = false
  private var dragging = false
  private var restingIndex = -1

  // A swipe down on a sheet that can't move lower; see watchSwipes.
  private var swipeStartX = 0f
  private var swipeStartY = 0f
  private var swipeCandidate = false
  private var swipeDragged = false

  // The stack opens the sheet with its screen's fragment added a moment later, and again
  // after the Activity is recreated (a dark mode switch), so the screen's view joining a
  // window is when the sheet can be found.
  private val presence =
    object : View.OnAttachStateChangeListener {
      override fun onViewAttachedToWindow(view: View) = applyReporting()

      override fun onViewDetachedFromWindow(view: View) = Unit
    }

  override fun attach(controller: HybridViewControllerSpec) {
    detach()
    val native = controller as? HybridViewController ?: error("NavigationSheet needs a nitro-ui view controller.")
    this.controller = native
    native.rootState.view.addOnAttachStateChangeListener(presence)
  }

  override fun configure(configuration: SheetConfiguration) {
    val detents = configuration.detents
    require(detents.isNotEmpty()) { "A sheet needs at least one detent." }
    require(detents.size <= 3) { "Android sheets can rest at 3 heights at most." }
    require(detents.all { it.value > 0 }) { "Sheet detents must be above 0." }
    require(detents.none { it.kind == SheetDetentKind.FRACTION && it.value > 1 }) { "A fraction detent can be at most 1." }
    configuration.selectedDetentIndex?.toInt()?.let { index ->
      require(index in detents.indices) { "Detent index $index is out of range for ${detents.size} detents." }
    }
    this.configuration = configuration
    apply()
  }

  override fun detach() {
    controller?.rootState?.view?.removeOnAttachStateChangeListener(presence)
    controller = null
    hooked = WeakReference(null)
    back?.remove()
    back = null
  }

  override fun setOnDetentChange(listener: Callback<(Double) -> Unit>?) {
    onDetentChange = listener
  }

  override fun setOnDismissAttempt(listener: Callback<() -> Unit>?) {
    onDismissAttempt = listener
  }

  private fun findSheet(): BottomSheetDialogFragment? {
    // The sheet holds the screen's fragment in its own child fragment manager.
    return controller?.fragment?.parentFragment as? BottomSheetDialogFragment
  }

  // Outside a JS call, an error (detents that don't go up once measured) is reported, not thrown.
  private fun applyReporting() {
    try {
      apply()
    } catch (error: Throwable) {
      GlobalErrorHandler.reportError(ErrorSource.UI_CALLBACK, error)
    }
  }

  private fun apply() {
    val configuration = configuration ?: return
    val fragment = findSheet() ?: return
    val dialog = fragment.dialog as? BottomSheetDialog ?: return
    val sheetView = dialog.findViewById<View>(com.google.android.material.R.id.design_bottom_sheet) ?: return
    val behavior = dialog.behavior
    hook(fragment, dialog, behavior)

    val decor = fragment.requireActivity().window.decorView
    val density = decor.resources.displayMetrics.density
    val navigationBar =
      ViewCompat.getRootWindowInsets(decor)?.getInsets(WindowInsetsCompat.Type.navigationBars())?.bottom ?: 0
    val screen = controller!!.rootState.view
    // A content detent adds the grabber and title bar above the screen, known once the sheet is laid out.
    if (configuration.detents.any { it.kind == SheetDetentKind.CONTENT } && !screen.isLaidOut) {
      screen.doOnNextLayout { applyReporting() }
    }
    val heights =
      configuration.detents.map { detent ->
        val height =
          when (detent.kind) {
            SheetDetentKind.FRACTION -> (decor.height * detent.value).toInt()
            // iOS leaves the bottom safe area out of a detent's height, so it's added here to match.
            SheetDetentKind.HEIGHT -> (detent.value * density).toInt() + navigationBar
            SheetDetentKind.CONTENT -> top(screen, sheetView) + (detent.value * density).toInt() + navigationBar
          }
        min(height, decor.height)
      }
    require(heights.zipWithNext().all { (low, high) -> low < high }) { "Sheet detents must go from lowest to highest." }

    // nitro-ui-navigation's ModalSheet.updateSheet, in pixels rather than fractions.
    // Material adds the navigation bar's height to the lowest stop, so it's taken off here.
    val lowest = heights.first() - navigationBar
    behavior.maxHeight = heights.last()
    when (heights.size) {
      1 -> {
        behavior.isFitToContents = true
        behavior.skipCollapsed = true
      }
      2 -> {
        behavior.isFitToContents = true
        behavior.skipCollapsed = false
        behavior.peekHeight = lowest
      }
      else -> {
        behavior.isFitToContents = false
        behavior.skipCollapsed = false
        behavior.peekHeight = lowest
        behavior.halfExpandedRatio = (heights[1].toFloat() / decor.height).coerceIn(0.01f, 0.99f)
        behavior.expandedOffset = decor.height - heights[2]
      }
    }
    detentCount = heights.size

    // Not cancelable also makes Material's sheet not hideable, so a drag stops at the lowest detent.
    fragment.isCancelable = configuration.dismissible
    back?.isEnabled = !configuration.dismissible
    behavior.isDraggableOnNestedScroll = configuration.expandsWhenScrolledToEdge

    val selected = configuration.selectedDetentIndex?.toInt()
    if (selected != null && !dragging) {
      val target = stateOf(selected)
      if (behavior.state != target) behavior.state = target
      restingIndex = selected
    } else if (restingIndex < 0) {
      restingIndex = indexOf(behavior.state) ?: 0
    }
    updateDim(dialog, restingIndex)
  }

  private fun hook(fragment: BottomSheetDialogFragment, dialog: BottomSheetDialog, behavior: BottomSheetBehavior<*>) {
    if (hooked.get() === dialog) return
    hooked = WeakReference(dialog)
    dragging = false
    restingIndex = -1
    behavior.addBottomSheetCallback(
      object : BottomSheetBehavior.BottomSheetCallback() {
        override fun onStateChanged(view: View, state: Int) {
          if (hooked.get() !== dialog) return
          if (state == BottomSheetBehavior.STATE_DRAGGING) {
            dragging = true
            swipeDragged = true
            return
          }
          val index = indexOf(state) ?: return
          val wasDragging = dragging
          dragging = false
          val previous = restingIndex
          restingIndex = index
          updateDim(dialog, index)
          if (!wasDragging) return
          // Only drags are reported, as UIKit does: the model already knows where it sent the sheet.
          if (index != previous) onDetentChange?.callOnUI(index.toDouble())
          // A drag down from the lowest detent of a sheet that can't close comes back to it.
          else if (index == 0 && configuration?.dismissible == false) onDismissAttempt?.callOnUI()
        }

        override fun onSlide(view: View, offset: Float) = Unit
      },
    )
    // Back reaches the dialog's window. Material ignores it on a sheet that can't close; this reports it.
    back =
      object : OnBackPressedCallback(configuration?.dismissible == false) {
        override fun handleOnBackPressed() {
          onDismissAttempt?.callOnUI()
        }
      }.also { dialog.onBackPressedDispatcher.addCallback(fragment, it) }
    watchSwipes(dialog, behavior)
    val outside = dialog.findViewById<View>(com.google.android.material.R.id.touch_outside) ?: return
    // Material's own listener cancels a cancelable dialog; this does the same and reports the rest.
    outside.setOnClickListener {
      if (fragment.isCancelable) dialog.cancel() else onDismissAttempt?.callOnUI()
    }
    // Over an undimmed detent, touches outside the sheet go to the screen behind it.
    outside.setOnTouchListener { _, event ->
      if (!undimmed) return@setOnTouchListener false
      val activity = fragment.activity ?: return@setOnTouchListener false
      val origin = IntArray(2)
      activity.window.decorView.getLocationOnScreen(origin)
      val copy = MotionEvent.obtain(event)
      copy.setLocation(event.rawX - origin[0], event.rawY - origin[1])
      activity.dispatchTouchEvent(copy)
      copy.recycle()
      true
    }
  }

  /**
   * Material's drag helper only takes a drag that moves the sheet, and a sheet that can't
   * close (so isn't hideable) can't move below its lowest detent, so a swipe down there never
   * reaches the BottomSheetCallback. The dialog window sees every touch first, so a downward
   * swipe that started on the sheet, didn't scroll content and never dragged it counts here.
   */
  private fun watchSwipes(dialog: BottomSheetDialog, behavior: BottomSheetBehavior<*>) {
    val window = dialog.window ?: return
    val original = window.callback ?: return
    val slop = android.view.ViewConfiguration.get(dialog.context).scaledTouchSlop
    window.callback =
      object : Window.Callback by original {
        override fun dispatchTouchEvent(event: MotionEvent): Boolean {
          track(dialog, behavior, event, slop)
          return original.dispatchTouchEvent(event)
        }
      }
  }

  private fun track(dialog: BottomSheetDialog, behavior: BottomSheetBehavior<*>, event: MotionEvent, slop: Int) {
    if (hooked.get() !== dialog) return
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        swipeStartX = event.rawX
        swipeStartY = event.rawY
        swipeDragged = false
        val sheetView = dialog.findViewById<View>(com.google.android.material.R.id.design_bottom_sheet)
        swipeCandidate =
          configuration?.dismissible == false &&
          restingIndex == 0 &&
          sheetView != null &&
          contains(sheetView, event.rawX, event.rawY) &&
          !scrollsUpUnder(sheetView, event.rawX, event.rawY)
      }
      MotionEvent.ACTION_POINTER_DOWN, MotionEvent.ACTION_CANCEL -> swipeCandidate = false
      MotionEvent.ACTION_UP -> {
        val dy = event.rawY - swipeStartY
        val dx = event.rawX - swipeStartX
        val settled = behavior.state != BottomSheetBehavior.STATE_DRAGGING && behavior.state != BottomSheetBehavior.STATE_SETTLING
        // A drag that did move the sheet is reported when it settles, in onStateChanged.
        if (swipeCandidate && !swipeDragged && settled && dy > slop * 2 && dy > abs(dx)) onDismissAttempt?.callOnUI()
        swipeCandidate = false
      }
    }
  }

  private fun contains(view: View, x: Float, y: Float): Boolean {
    val origin = IntArray(2)
    view.getLocationOnScreen(origin)
    return x >= origin[0] && x < origin[0] + view.width && y >= origin[1] && y < origin[1] + view.height
  }

  /** Whether a view under the point can scroll back up, so a swipe down there is a scroll. */
  private fun scrollsUpUnder(view: View, x: Float, y: Float): Boolean {
    if (view.visibility != View.VISIBLE || !contains(view, x, y)) return false
    if (view.canScrollVertically(-1)) return true
    val group = view as? ViewGroup ?: return false
    return (0 until group.childCount).any { scrollsUpUnder(group.getChildAt(it), x, y) }
  }

  private fun updateDim(dialog: BottomSheetDialog, index: Int) {
    val largest = configuration?.largestUndimmedDetentIndex?.toInt() ?: -1
    undimmed = index in 0..largest
    val window = dialog.window ?: return
    if (undimmed) window.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
    else window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
  }

  private fun stateOf(index: Int): Int =
    when {
      index == detentCount - 1 -> BottomSheetBehavior.STATE_EXPANDED
      index == 0 -> BottomSheetBehavior.STATE_COLLAPSED
      else -> BottomSheetBehavior.STATE_HALF_EXPANDED
    }

  private fun indexOf(state: Int): Int? =
    when (state) {
      BottomSheetBehavior.STATE_EXPANDED -> detentCount - 1
      BottomSheetBehavior.STATE_HALF_EXPANDED -> if (detentCount == 3) 1 else null
      BottomSheetBehavior.STATE_COLLAPSED -> if (detentCount > 1) 0 else null
      else -> null
    }

  /** How far `view` sits below the top of `ancestor`, in pixels. */
  private fun top(view: View, ancestor: View): Int {
    var offset = 0
    var at: View? = view
    while (at != null && at !== ancestor) {
      offset += at.top
      at = at.parent as? View
    }
    return offset
  }

  companion object : HybridNavigationSheetSpec.Companion {
    override fun constructor() = HybridNavigationSheet()
  }
}
