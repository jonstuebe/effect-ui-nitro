package com.margelo.nitro.app.notifications

import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import androidx.core.graphics.PathParser
import androidx.core.graphics.drawable.IconCompat

/**
 * The status-bar icon. Android rejects a notification without a valid small
 * icon, and the launcher icon is often missing (0) or full colour, which the
 * status bar draws as a solid blob.
 *
 * An app picks its own monochrome drawable with, in AndroidManifest.xml's
 * <application>:
 *
 *   <meta-data android:name="com.margelo.nitro.app.notifications.default_icon"
 *     android:resource="@drawable/ic_notification" />
 *
 * Otherwise the module draws a bell, since local modules ship no resources.
 */
internal object NotificationIcon {
  const val META_DATA_KEY = "com.margelo.nitro.app.notifications.default_icon"

  // Material's "notifications" glyph, on a 24 × 24 grid.
  private const val BELL =
    "M12 22c1.1 0 2-.9 2-2h-4c0 1.1.89 2 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4" +
      "c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z"

  @Volatile private var bell: IconCompat? = null

  fun resolve(context: Context): IconCompat {
    configuredResource(context)?.let { return IconCompat.createWithResource(context, it) }
    return bell ?: drawBell(context).also { bell = it }
  }

  private fun configuredResource(context: Context): Int? = try {
    val info = context.packageManager.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA)
    info.metaData?.getInt(META_DATA_KEY, 0)?.takeIf { it != 0 }
  } catch (_: PackageManager.NameNotFoundException) {
    null
  }

  private fun drawBell(context: Context): IconCompat {
    // The status bar shows small icons at 24 dp.
    val size = (24 * context.resources.displayMetrics.density).toInt().coerceAtLeast(24)
    val path = PathParser.createPathFromPathData(BELL)
    path.transform(Matrix().apply { setScale(size / 24f, size / 24f) })
    val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    Canvas(bitmap).drawPath(path, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE })
    return IconCompat.createWithBitmap(bitmap)
  }
}
