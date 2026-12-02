package com.margelo.nitro.app.location

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.SensorManager
import android.location.Address
import android.location.Geocoder
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import androidx.core.location.LocationListenerCompat
import androidx.core.location.LocationManagerCompat
import androidx.core.location.LocationRequestCompat
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.core.resolved
import com.margelo.nitro.renderer.AndroidHost
import java.io.IOException
import java.util.Locale

/**
 * The device's location through the framework `LocationManager`, so the
 * app needs no Google Play Services: a port of expo-location's foreground
 * API, which uses Play Services' fused provider instead. From Android 12
 * the framework has its own fused provider, which this prefers; before,
 * it picks GPS or the network provider by accuracy. Calls arrive on the
 * main Looper, which also delivers fixes.
 */
class HybridLocation : HybridLocationSpec() {
  // Read lazily: AndroidHost.context throws until the Activity attaches.
  private val context: Context get() = AndroidHost.context.applicationContext
  private val manager: LocationManager
    get() = context.getSystemService(LocationManager::class.java)
      ?: throw LocationException(LocationException.Code.UNAVAILABLE, "This device has no location service.")
  private val mainHandler = Handler(Looper.getMainLooper())

  override fun hasServicesEnabled(): Promise<Boolean> {
    val manager = context.getSystemService(LocationManager::class.java) ?: return Promise.resolved(false)
    return Promise.resolved(LocationManagerCompat.isLocationEnabled(manager))
  }

  override fun getCurrentPosition(accuracy: LocationAccuracy, timeoutMs: Double?): Promise<LocationObject> {
    return try {
      if (timeoutMs != null && (timeoutMs.isNaN() || timeoutMs.isInfinite() || timeoutMs <= 0)) {
        throw LocationException(LocationException.Code.FAILED, "The timeout must be a positive number of milliseconds.")
      }
      ensureAuthorized()
      val manager = manager
      val provider = provider(manager, accuracy)
      val promise = Promise<LocationObject>()
      val cancellation = CancellationSignal()
      var finished = false
      val finish = { result: Result<LocationObject> ->
        if (!finished) {
          finished = true
          result.fold(promise::resolve, promise::reject)
        }
      }
      val timeout = timeoutMs?.let {
        Runnable {
          cancellation.cancel()
          finish(Result.failure(LocationException(LocationException.Code.TIMEOUT, "No fix arrived within ${it.toLong()} ms.")))
        }.also { runnable -> mainHandler.postDelayed(runnable, it.toLong()) }
      }
      // The compat call gives up after 30 seconds by itself, with null.
      LocationManagerCompat.getCurrentLocation(manager, provider, cancellation, ContextCompat.getMainExecutor(context)) { location ->
        timeout?.let(mainHandler::removeCallbacks)
        finish(
          if (location != null) Result.success(location.toLocationObject())
          else Result.failure(LocationException(LocationException.Code.UNAVAILABLE, "The device couldn't work out where it is."))
        )
      }
      promise
    } catch (error: LocationException) {
      Promise.rejected(error)
    } catch (error: SecurityException) {
      Promise.rejected(permissionDenied(error))
    }
  }

  override fun getLastKnownPosition(maxAgeMs: Double?, requiredAccuracy: Double?): Promise<LocationObject?> {
    return try {
      ensureAuthorized()
      val newest = lastKnownLocation(manager)
      val now = System.currentTimeMillis()
      val fits = newest != null &&
        (maxAgeMs == null || now - newest.time <= maxAgeMs) &&
        (requiredAccuracy == null || (newest.hasAccuracy() && newest.accuracy <= requiredAccuracy))
      Promise.resolved(if (fits) newest?.toLocationObject() else null)
    } catch (error: LocationException) {
      Promise.rejected(error)
    }
  }

  override fun addPositionListener(
    accuracy: LocationAccuracy,
    timeIntervalMs: Double,
    distanceInterval: Double,
    onPosition: Callback<(location: LocationObject) -> Unit>,
    onError: Callback<(message: String) -> Unit>
  ): ListenerSubscription {
    if (timeIntervalMs.isNaN() || timeIntervalMs.isInfinite() || distanceInterval.isNaN() || distanceInterval.isInfinite()) {
      throw LocationException(LocationException.Code.FAILED, "The time and distance intervals must be numbers.")
    }
    ensureAuthorized()
    val manager = manager
    val provider = provider(manager, accuracy)
    val interval = maxOf(timeIntervalMs, 0.0).toLong()
    val request = LocationRequestCompat.Builder(interval)
      .setQuality(accuracy.quality)
      .setMinUpdateIntervalMillis(interval)
      .setMinUpdateDistanceMeters(maxOf(distanceInterval, 0.0).toFloat())
      .build()
    var isActive = true
    lateinit var listener: LocationListenerCompat
    val stop = {
      if (isActive) {
        isActive = false
        LocationManagerCompat.removeUpdates(manager, listener)
      }
    }
    listener = object : LocationListenerCompat {
      override fun onLocationChanged(location: Location) {
        if (isActive) onPosition.callAndForget(location.toLocationObject())
      }

      // Location turned off while watching: say so rather than go quiet.
      override fun onProviderDisabled(disabled: String) {
        if (disabled != provider || !isActive) return
        stop()
        onError.callAndForget("[${LocationException.Code.SERVICES_DISABLED.value}] Location services were turned off.")
      }
    }
    try {
      LocationManagerCompat.requestLocationUpdates(manager, provider, request, listener, Looper.getMainLooper())
    } catch (error: SecurityException) {
      throw permissionDenied(error)
    }
    val remove: Callback<() -> Unit> = Callback.native {
      mainHandler.post { stop() }
      Unit
    }
    return ListenerSubscription(remove)
  }

  override fun addHeadingListener(
    onHeading: Callback<(heading: HeadingObject) -> Unit>,
    onError: Callback<(message: String) -> Unit>
  ): ListenerSubscription {
    val sensors = context.getSystemService(SensorManager::class.java)
      ?: throw LocationException(LocationException.Code.UNAVAILABLE, "This device has no compass.")
    // The declination needs a location; without the permission, true north is left out.
    val location = if (isAuthorized()) lastKnownLocation(manager) else null
    val feed = HeadingFeed(sensors, location) { onHeading.callAndForget(it) }
    if (!feed.isAvailable) throw LocationException(LocationException.Code.UNAVAILABLE, "This device has no compass.")
    feed.start()
    val remove: Callback<() -> Unit> = Callback.native {
      feed.stop()
      Unit
    }
    return ListenerSubscription(remove)
  }

  override fun reverseGeocode(latitude: Double, longitude: Double): Promise<Array<GeocodedAddress>> {
    if (latitude !in -90.0..90.0 || longitude !in -180.0..180.0) {
      return Promise.rejected(LocationException(LocationException.Code.FAILED, "$latitude, $longitude isn't a valid coordinate."))
    }
    if (!Geocoder.isPresent()) {
      return Promise.rejected(LocationException(LocationException.Code.UNAVAILABLE, "This device has no geocoder."))
    }
    val geocoder = Geocoder(context, Locale.getDefault())
    if (Build.VERSION.SDK_INT >= 33) {
      val promise = Promise<Array<GeocodedAddress>>()
      geocoder.getFromLocation(latitude, longitude, MAX_ADDRESSES, object : Geocoder.GeocodeListener {
        override fun onGeocode(addresses: MutableList<Address>) {
          promise.resolve(addresses.map { it.toGeocodedAddress() }.toTypedArray())
        }

        override fun onError(errorMessage: String?) {
          promise.reject(LocationException(LocationException.Code.FAILED, errorMessage ?: "The geocoder failed."))
        }
      })
      return promise
    }
    // Before Android 13 the geocoder blocks while it asks the network.
    return Promise.parallel {
      try {
        @Suppress("DEPRECATION")
        (geocoder.getFromLocation(latitude, longitude, MAX_ADDRESSES) ?: emptyList()).map { it.toGeocodedAddress() }.toTypedArray()
      } catch (error: IOException) {
        throw LocationException(LocationException.Code.FAILED, "The geocoder couldn't be reached: ${error.message}", error)
      }
    }
  }

  // Helpers

  private fun isGranted(permission: String) =
    ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

  private fun isAuthorized() =
    isGranted(Manifest.permission.ACCESS_FINE_LOCATION) || isGranted(Manifest.permission.ACCESS_COARSE_LOCATION)

  /** Location needs fine or coarse location, which Permissions asks for. */
  private fun ensureAuthorized() {
    if (!isAuthorized()) {
      throw LocationException(
        LocationException.Code.PERMISSION_DENIED,
        "Location access isn't granted. Request location-foreground first."
      )
    }
  }

  /**
   * The framework's fused provider when there is one (Android 12 and later)
   * honours the request's quality itself. Otherwise GPS for `high` and
   * above, the network provider for less, and either when the other is off.
   * GPS needs fine location, so approximate-only access uses the network.
   */
  private fun provider(manager: LocationManager, accuracy: LocationAccuracy): String {
    if (!LocationManagerCompat.isLocationEnabled(manager)) {
      throw LocationException(LocationException.Code.SERVICES_DISABLED, "Location services are off. Turn them on in Settings › Location.")
    }
    val enabled = { provider: String -> LocationManagerCompat.hasProvider(manager, provider) && manager.isProviderEnabled(provider) }
    if (Build.VERSION.SDK_INT >= 31 && enabled(LocationManager.FUSED_PROVIDER)) return LocationManager.FUSED_PROVIDER
    val fine = isGranted(Manifest.permission.ACCESS_FINE_LOCATION)
    val gps = fine && enabled(LocationManager.GPS_PROVIDER)
    val network = enabled(LocationManager.NETWORK_PROVIDER)
    val wantsGps = accuracy.quality == LocationRequestCompat.QUALITY_HIGH_ACCURACY
    return when {
      gps && (wantsGps || !network) -> LocationManager.GPS_PROVIDER
      network -> LocationManager.NETWORK_PROVIDER
      else -> throw LocationException(
        LocationException.Code.UNAVAILABLE,
        if (fine) "No location provider is available." else "Approximate location needs the network location provider, which is off."
      )
    }
  }

  /** The newest fix any provider has, without asking for a new one. */
  private fun lastKnownLocation(manager: LocationManager): Location? =
    manager.getProviders(true)
      .mapNotNull { provider ->
        try {
          manager.getLastKnownLocation(provider)
        } catch (_: SecurityException) {
          // GPS with approximate-only access.
          null
        }
      }
      .maxByOrNull { it.time }

  private fun permissionDenied(error: SecurityException) =
    LocationException(LocationException.Code.PERMISSION_DENIED, "Location access isn't granted: ${error.message}", error)

  companion object : HybridLocationSpec.Companion {
    override fun constructor() = HybridLocation()

    private const val MAX_ADDRESSES = 5
  }
}

/** Expo's mapping of its `Accuracy` values onto request qualities. */
private val LocationAccuracy.quality: Int
  get() = when (this) {
    LocationAccuracy.LOWEST -> LocationRequestCompat.QUALITY_LOW_POWER
    LocationAccuracy.LOW, LocationAccuracy.BALANCED -> LocationRequestCompat.QUALITY_BALANCED_POWER_ACCURACY
    LocationAccuracy.HIGH, LocationAccuracy.HIGHEST, LocationAccuracy.BEST_FOR_NAVIGATION ->
      LocationRequestCompat.QUALITY_HIGH_ACCURACY
  }

private fun Address.toGeocodedAddress() = GeocodedAddress(
  name = featureName,
  streetNumber = subThoroughfare,
  street = thoroughfare,
  district = subLocality,
  city = locality,
  subregion = subAdminArea,
  region = adminArea,
  postalCode = postalCode,
  country = countryName,
  isoCountryCode = countryCode,
  // Android's Address has no time zone.
  timezone = null,
  formattedAddress = if (maxAddressLineIndex >= 0) (0..maxAddressLineIndex).joinToString(", ") { getAddressLine(it) } else null
)
