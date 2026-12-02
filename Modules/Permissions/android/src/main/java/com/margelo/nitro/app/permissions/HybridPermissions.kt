package com.margelo.nitro.app.permissions

import android.Manifest
import android.app.Activity
import android.app.Application
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.core.resolved
import com.margelo.nitro.renderer.ActivityAttachment
import com.margelo.nitro.renderer.AndroidHost
import java.util.UUID

/**
 * Runtime permissions through the Activity's result registry, the
 * `RequestMultiplePermissions` contract. Calls arrive on the main Looper.
 *
 * Android doesn't say whether a denied permission can still prompt, so this
 * tracks it the way react-native-permissions does: a denial while the system
 * wanted a rationale shown, or a second denial, means "don't ask again".
 * That's kept in SharedPreferences, so `getPermission` can report
 * `canAskAgain` without asking.
 */
class HybridPermissions : HybridPermissionsSpec(), ActivityAttachment {
  /** The open request. One at a time: the system shows one dialog at a time. */
  private class Request(
    val key: String,
    val kind: PermissionKind,
    val permissions: List<String>,
    val rationaleBefore: Map<String, Boolean>,
    val promise: Promise<NativePermissionResponse>
  ) {
    var launcher: ActivityResultLauncher<Array<String>>? = null
  }

  private var pending: Request? = null
  private val listeners = mutableSetOf<Callback<() -> Unit>>()
  private var watchingLifecycle = false

  // Read lazily: AndroidHost.context throws until the Activity attaches.
  private val context: Context get() = AndroidHost.context.applicationContext
  private val prefs: SharedPreferences get() = context.getSharedPreferences("app.permissions", Context.MODE_PRIVATE)
  private val activity: FragmentActivity?
    get() = try {
      AndroidHost.activity
    } catch (_: IllegalStateException) {
      null
    }

  init {
    AndroidHost.register(this)
  }

  override fun getPermission(kind: PermissionKind): Promise<NativePermissionResponse> =
    Promise.resolved(response(kind))

  override fun requestPermission(kind: PermissionKind): Promise<NativePermissionResponse> {
    val permissions = kind.androidPermissions()
    // Nothing to ask for (notifications before Android 13, write-only media
    // from Android 10), or nothing left to: report the state as it is.
    if (permissions.isEmpty() || kind.grantedStatus(::isGranted) == PermissionStatus.GRANTED) {
      return Promise.resolved(response(kind))
    }
    val undeclared = permissions.filterNot(declared()::contains)
    if (undeclared.isNotEmpty()) {
      // Android denies an undeclared permission without showing anything.
      return Promise.rejected(
        IllegalStateException("This app's AndroidManifest.xml doesn't declare ${undeclared.joinToString()}, which $kind needs.")
      )
    }
    if (kind == PermissionKind.LOCATION_BACKGROUND && PermissionKind.LOCATION_FOREGROUND.grantedStatus(::isGranted) == null) {
      // Android 11 ignores a background request without foreground location.
      return Promise.rejected(
        IllegalStateException("Ask for location-foreground first: background location is an upgrade from it.")
      )
    }
    if (pending != null) return Promise.rejected(IllegalStateException("A permission request is already open."))
    val activity = activity
      ?: return Promise.rejected(IllegalStateException("There's no screen to show the permission dialog over."))

    val request = Request(
      key = "app.permissions.${UUID.randomUUID()}",
      kind = kind,
      permissions = permissions,
      rationaleBefore = permissions.associateWith(activity::shouldShowRequestPermissionRationale),
      promise = Promise()
    )
    pending = request
    try {
      launch(request, activity)
    } catch (error: RuntimeException) {
      request.launcher?.unregister()
      pending = null
      return Promise.rejected(error)
    }
    return request.promise
  }

  override fun openSettings(): Promise<Unit> {
    val activity = activity
    val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
    if (activity == null) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return try {
      (activity ?: context).startActivity(intent)
      Promise.resolved()
    } catch (error: RuntimeException) {
      Promise.rejected(IllegalStateException("Settings didn't open.", error))
    }
  }

  override fun addForegroundListener(listener: Callback<() -> Unit>): ListenerSubscription {
    synchronized(listeners) { listeners.add(listener) }
    if (!watchingLifecycle) {
      watchingLifecycle = true
      (context as Application).registerActivityLifecycleCallbacks(lifecycleCallbacks)
    }
    val remove: Callback<() -> Unit> = Callback.native {
      synchronized(listeners) { listeners.remove(listener) }
      Unit
    }
    return ListenerSubscription(remove)
  }

  // Re-register an open request with a recreated Activity under the same
  // key: its registry then delivers the result the old one was waiting for.
  override fun onActivityAttached(activity: FragmentActivity) {
    val request = pending ?: return
    if (request.launcher != null) return
    register(request, activity)
  }

  override fun onActivityDetached() {
    // The old registry goes with its Activity. Unregistering would drop the
    // result the next one restores.
    pending?.launcher = null
  }

  private fun launch(request: Request, activity: FragmentActivity) {
    register(request, activity).launch(request.permissions.toTypedArray())
  }

  private fun register(request: Request, activity: FragmentActivity): ActivityResultLauncher<Array<String>> {
    val launcher = activity.activityResultRegistry.register(
      request.key,
      ActivityResultContracts.RequestMultiplePermissions()
    ) { results -> finish(request, results) }
    request.launcher = launcher
    return launcher
  }

  private fun finish(request: Request, results: Map<String, Boolean>) {
    if (pending !== request) return
    request.launcher?.unregister()
    pending = null
    // An empty result means the request was interrupted, not answered.
    if (results.isNotEmpty()) record(request)
    request.promise.resolve(response(request.kind))
  }

  /** Remembers which permissions this answer left denied, or blocked. */
  private fun record(request: Request) {
    val activity = activity
    val editor = prefs.edit()
    for (permission in request.permissions) {
      if (permission == Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED) continue
      val before = prefs.getString(permission, null)
      val rationaleAfter = activity?.shouldShowRequestPermissionRationale(permission) ?: false
      when {
        isGranted(permission) -> editor.remove(permission)
        // Denied once: the system will prompt again, with a rationale first.
        rationaleAfter -> editor.putString(permission, DENIED)
        // Denied again, or "Don't ask again": the system won't prompt.
        request.rationaleBefore[permission] == true || before != null -> editor.putString(permission, BLOCKED)
        // Neither: the dialog was dismissed, which doesn't count as an answer.
        else -> {}
      }
    }
    editor.apply()
  }

  private fun response(kind: PermissionKind): NativePermissionResponse {
    if (kind == PermissionKind.NOTIFICATIONS && Build.VERSION.SDK_INT < 33) {
      // On by default, and only Settings turns them off.
      val enabled = context.getSystemService(NotificationManager::class.java)?.areNotificationsEnabled() ?: true
      return if (enabled) NativePermissionResponse(PermissionStatus.GRANTED, true)
      else NativePermissionResponse(PermissionStatus.DENIED, false)
    }
    val permissions = kind.androidPermissions()
    val status = kind.grantedStatus(::isGranted)
    if (status == PermissionStatus.GRANTED) return NativePermissionResponse(status, true)
    // What's still missing: the precise location or full library a limited grant lacks.
    val missing = permissions.filter {
      !isGranted(it) && it != Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED &&
        !(status == PermissionStatus.LIMITED && it == Manifest.permission.ACCESS_COARSE_LOCATION)
    }
    val activity = activity
    val rationale = { permission: String -> activity?.shouldShowRequestPermissionRationale(permission) ?: false }
    // A rationale means the system will prompt again, whatever we recorded.
    val blocked = missing.any { prefs.getString(it, null) == BLOCKED && !rationale(it) }
    if (status == PermissionStatus.LIMITED) return NativePermissionResponse(status, !blocked)
    val denied = missing.any { rationale(it) || prefs.getString(it, null) != null }
    return when {
      blocked -> NativePermissionResponse(PermissionStatus.DENIED, false)
      denied -> NativePermissionResponse(PermissionStatus.DENIED, true)
      else -> NativePermissionResponse(PermissionStatus.UNDETERMINED, true)
    }
  }

  private fun isGranted(permission: String): Boolean =
    context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

  private fun declared(): Set<String> {
    val info = if (Build.VERSION.SDK_INT >= 33) {
      context.packageManager.getPackageInfo(context.packageName, PackageManager.PackageInfoFlags.of(PackageManager.GET_PERMISSIONS.toLong()))
    } else {
      @Suppress("DEPRECATION")
      context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS)
    }
    return info.requestedPermissions?.toSet() ?: emptySet()
  }

  // Resumes include the permission dialog closing; JavaScript skips
  // reports that didn't change.
  private val lifecycleCallbacks = object : Application.ActivityLifecycleCallbacks {
    override fun onActivityResumed(activity: Activity) {
      val current = synchronized(listeners) { listeners.toList() }
      for (listener in current) listener.callAndForget()
    }
    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
    override fun onActivityStarted(activity: Activity) {}
    override fun onActivityPaused(activity: Activity) {}
    override fun onActivityStopped(activity: Activity) {}
    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
    override fun onActivityDestroyed(activity: Activity) {}
  }

  companion object : HybridPermissionsSpec.Companion {
    private const val DENIED = "denied"
    private const val BLOCKED = "blocked"

    override fun constructor() = HybridPermissions()
  }
}
