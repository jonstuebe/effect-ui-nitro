package com.margelo.nitro.app.location

import android.location.Location
import android.os.Build

/** Fields a fix doesn't have are left out, as Core Location's negative values are on iOS. */
internal fun Location.toLocationObject(): LocationObject {
  val hasVerticalAccuracy = hasVerticalAccuracy()
  return LocationObject(
    coords = LocationCoords(
      latitude = latitude,
      longitude = longitude,
      altitude = if (hasAltitude()) altitude else null,
      accuracy = if (hasAccuracy()) accuracy.toDouble() else null,
      altitudeAccuracy = if (hasAltitude() && hasVerticalAccuracy) verticalAccuracyMeters.toDouble() else null,
      heading = if (hasBearing()) bearing.toDouble() else null,
      speed = if (hasSpeed()) speed.toDouble() else null
    ),
    timestamp = time.toDouble(),
    mocked = if (Build.VERSION.SDK_INT >= 31) isMock else @Suppress("DEPRECATION") isFromMockProvider
  )
}
