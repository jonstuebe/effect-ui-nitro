package com.margelo.nitro.app.permissions

import android.Manifest
import android.os.Build

/**
 * The Android runtime permissions behind each kind, for API 26 to 36. A kind
 * with none (notifications before Android 13, write-only media from Android
 * 10) has no dialog: its state comes from elsewhere, or it's always granted.
 */
internal fun PermissionKind.androidPermissions(): List<String> = when (this) {
  PermissionKind.CAMERA -> listOf(Manifest.permission.CAMERA)
  PermissionKind.MICROPHONE -> listOf(Manifest.permission.RECORD_AUDIO)
  PermissionKind.MEDIA_LIBRARY -> when {
    // Android 14 lets the person pick some photos instead: the dialog offers
    // that only to apps that also ask for READ_MEDIA_VISUAL_USER_SELECTED.
    Build.VERSION.SDK_INT >= 34 -> listOf(
      Manifest.permission.READ_MEDIA_IMAGES,
      Manifest.permission.READ_MEDIA_VIDEO,
      Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED
    )
    Build.VERSION.SDK_INT >= 33 -> listOf(Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO)
    else -> listOf(Manifest.permission.READ_EXTERNAL_STORAGE)
  }
  // From Android 10, an app adds its own files to MediaStore without a permission.
  PermissionKind.MEDIA_LIBRARY_WRITE_ONLY ->
    if (Build.VERSION.SDK_INT >= 29) emptyList() else listOf(Manifest.permission.WRITE_EXTERNAL_STORAGE)
  PermissionKind.LOCATION_FOREGROUND ->
    listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
  // Before Android 10, foreground location also covers the background.
  PermissionKind.LOCATION_BACKGROUND ->
    if (Build.VERSION.SDK_INT >= 29) listOf(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
    else listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
  PermissionKind.NOTIFICATIONS ->
    if (Build.VERSION.SDK_INT >= 33) listOf(Manifest.permission.POST_NOTIFICATIONS) else emptyList()
}

/**
 * How far a kind is granted, from which of its permissions are: `GRANTED`,
 * `LIMITED` (some photos, approximate location), or null for not at all.
 */
internal fun PermissionKind.grantedStatus(isGranted: (String) -> Boolean): PermissionStatus? {
  val fine = isGranted(Manifest.permission.ACCESS_FINE_LOCATION)
  val coarse = isGranted(Manifest.permission.ACCESS_COARSE_LOCATION)
  return when (this) {
    PermissionKind.MEDIA_LIBRARY -> when {
      androidPermissions().filter { it != Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED }.all(isGranted) ->
        PermissionStatus.GRANTED
      Build.VERSION.SDK_INT >= 34 && isGranted(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED) ->
        PermissionStatus.LIMITED
      else -> null
    }
    PermissionKind.LOCATION_FOREGROUND -> locationStatus(fine, coarse)
    PermissionKind.LOCATION_BACKGROUND ->
      if (Build.VERSION.SDK_INT < 29 || isGranted(Manifest.permission.ACCESS_BACKGROUND_LOCATION)) {
        locationStatus(fine, coarse)
      } else {
        null
      }
    else -> if (androidPermissions().all(isGranted)) PermissionStatus.GRANTED else null
  }
}

private fun locationStatus(fine: Boolean, coarse: Boolean): PermissionStatus? = when {
  fine -> PermissionStatus.GRANTED
  coarse -> PermissionStatus.LIMITED
  else -> null
}
