import { Android, iOS, type HybridObject } from 'nitro-core'
import type { GeocodedAddress } from './types/GeocodedAddress'
import type { HeadingObject } from './types/HeadingObject'
import type { ListenerSubscription } from './types/ListenerSubscription'
import type { LocationAccuracy } from './types/LocationAccuracy'
import type { LocationObject } from './types/LocationObject'

export * from '#nitro/Location'

/**
 * The device's location: Core Location on iOS, the framework
 * `LocationManager` on Android (no Google Play Services). nitro-ui 0.3.0 has
 * no location API. Modelled on `expo-location`, foreground only.
 *
 * Location calls need the foreground location permission, which the
 * Permissions module asks for. Failures start with a code in brackets, which
 * JavaScript turns into a typed error: `[permission-denied]`,
 * `[services-disabled]`, `[timeout]`, `[unavailable]` or `[failed]`.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridLocation' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridLocation' } })
export declare class Location extends HybridObject {
  public constructor()

  /** Whether location services are on for the device (iOS) or any provider is enabled (Android). */
  hasServicesEnabled(): Promise<boolean>

  /**
   * A fresh fix at the accuracy asked for. Rejects with `[timeout]` when
   * none arrives within `timeoutMs`; without one, the system's own limit
   * applies (about 30 s on Android).
   */
  getCurrentPosition(accuracy: LocationAccuracy, timeoutMs?: number): Promise<LocationObject>

  /**
   * The newest fix the system already has, without asking for a new one, or
   * undefined when there's none no older than `maxAgeMs` and no less precise
   * than `requiredAccuracy` metres.
   */
  getLastKnownPosition(maxAgeMs?: number, requiredAccuracy?: number): Promise<LocationObject | undefined>

  /**
   * Fixes as the device moves, no more often than `timeIntervalMs` (Android;
   * iOS has no time interval) and once it has moved `distanceInterval`
   * metres. Errors after it starts arrive on `onError`, and end the listener.
   */
  addPositionListener(
    accuracy: LocationAccuracy,
    timeIntervalMs: number,
    distanceInterval: number,
    onPosition: (location: LocationObject) => void,
    onError: (message: string) => void
  ): ListenerSubscription

  /** The compass heading as it changes. Throws `[unavailable]` without a compass (the iOS simulator). */
  addHeadingListener(
    onHeading: (heading: HeadingObject) => void,
    onError: (message: string) => void
  ): ListenerSubscription

  /** The addresses at a coordinate: `CLGeocoder` on iOS, `Geocoder` on Android. Needs a network connection. */
  reverseGeocode(latitude: number, longitude: number): Promise<GeocodedAddress[]>
}
