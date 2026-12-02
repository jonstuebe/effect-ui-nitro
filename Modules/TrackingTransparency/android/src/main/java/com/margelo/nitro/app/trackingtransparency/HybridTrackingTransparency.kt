package com.margelo.nitro.app.trackingtransparency

import com.google.android.gms.ads.identifier.AdvertisingIdClient
import com.google.android.gms.common.GooglePlayServicesNotAvailableException
import com.google.android.gms.common.GooglePlayServicesRepairableException
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost
import java.io.IOException
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Android has no tracking prompt. As Expo does, tracking counts as granted,
 * except that here an ad-personalization opt-out (Settings > Google > Ads, or
 * a deleted advertising ID on Android 12+) counts as denied: the app can't
 * ask, only the person can change it. Both come from Google Play services'
 * `AdvertisingIdClient`, which blocks, so it runs off the main thread.
 */
class HybridTrackingTransparency : HybridTrackingTransparencySpec() {
  private val context get() = AndroidHost.context.applicationContext
  /** Matches iOS, where one prompt shows at a time. */
  private val requesting = AtomicBoolean(false)

  override val hasPrompt: Boolean
    get() = false

  override fun getPermission(): Promise<NativeTrackingResponse> = Promise.parallel { response() }

  override fun requestPermission(): Promise<NativeTrackingResponse> {
    if (!requesting.compareAndSet(false, true)) {
      return Promise.rejected(IllegalStateException("A tracking request is already open."))
    }
    return Promise.parallel {
      try {
        response()
      } finally {
        requesting.set(false)
      }
    }
  }

  override fun getAdvertisingId(): Promise<String> = Promise.parallel {
    // Null on some devices with no ID yet; JavaScript reads zeros as no ID.
    advertisingInfo().id ?: NO_ID
  }

  private fun response(): NativeTrackingResponse {
    val optedOut = try {
      advertisingInfo().isLimitAdTrackingEnabled
    } catch (error: IllegalStateException) {
      // Without Play services there's no opt-out to read: granted, as Expo says.
      false
    }
    return if (optedOut) {
      NativeTrackingResponse(TrackingStatus.DENIED, false)
    } else {
      NativeTrackingResponse(TrackingStatus.GRANTED, true)
    }
  }

  private fun advertisingInfo(): AdvertisingIdClient.Info =
    try {
      AdvertisingIdClient.getAdvertisingIdInfo(context)
    } catch (error: GooglePlayServicesNotAvailableException) {
      throw IllegalStateException("Google Play services isn't on this device, so it has no advertising ID.", error)
    } catch (error: GooglePlayServicesRepairableException) {
      throw IllegalStateException("Google Play services needs an update before it can give the advertising ID.", error)
    } catch (error: IOException) {
      throw IllegalStateException("Couldn't reach Google Play services for the advertising ID.", error)
    }

  companion object : HybridTrackingTransparencySpec.Companion {
    private const val NO_ID = "00000000-0000-0000-0000-000000000000"

    override fun constructor() = HybridTrackingTransparency()
  }
}
