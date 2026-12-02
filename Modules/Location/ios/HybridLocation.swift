internal import Contacts
internal import CoreLocation
internal import Foundation
internal import NitroModules

/// The device's location through Core Location, a port of expo-location's
/// foreground API. The host calls in on the main thread, which is where each
/// `CLLocationManager` has to live for its delegate to be called.
final class HybridLocation: HybridLocationSpec {
  /// Reads authorization and the last fix; requests and watchers have their own.
  private let manager = CLLocationManager()
  /// Kept alive until they finish or are removed.
  private var requests: [UUID: PositionRequest] = [:]
  private var watchers: [UUID: LocationWatcher] = [:]

  deinit {
    for watcher in watchers.values { watcher.stop() }
  }

  func hasServicesEnabled() throws -> any Promise<Bool> {
    // Off the main thread: iOS warns that this can block it.
    .async { CLLocationManager.locationServicesEnabled() }
  }

  func getCurrentPosition(accuracy: LocationAccuracy, timeoutMs: Double?) throws -> any Promise<LocationObject> {
    try ensureAuthorized()
    if let timeoutMs, !timeoutMs.isFinite || timeoutMs <= 0 {
      throw LocationFailure.failed.error("The timeout must be a positive number of milliseconds.")
    }
    let id = UUID()
    let request = PositionRequest(accuracy: accuracy, timeoutMs: timeoutMs) { [weak self] in
      self?.requests.removeValue(forKey: id)
    }
    requests[id] = request
    return request.result
  }

  func getLastKnownPosition(maxAgeMs: Double?, requiredAccuracy: Double?) throws -> any Promise<LocationObject?> {
    try ensureAuthorized()
    guard let location = manager.location else { return .resolved(with: nil) }
    let age = -location.timestamp.timeIntervalSinceNow * 1000
    if let maxAgeMs, age > maxAgeMs { return .resolved(with: nil) }
    if let requiredAccuracy, location.horizontalAccuracy < 0 || location.horizontalAccuracy > requiredAccuracy {
      return .resolved(with: nil)
    }
    return .resolved(with: location.toLocationObject())
  }

  func addPositionListener(
    accuracy: LocationAccuracy,
    timeIntervalMs: Double,
    distanceInterval: Double,
    onPosition: any Callback<LocationObject, Void>,
    onError: any Callback<String, Void>
  ) throws -> ListenerSubscription {
    try ensureAuthorized()
    guard timeIntervalMs.isFinite, distanceInterval.isFinite else {
      throw LocationFailure.failed.error("The time and distance intervals must be numbers.")
    }
    return watch { onEnd in
      LocationWatcher(
        accuracy: accuracy,
        timeIntervalMs: timeIntervalMs,
        distanceInterval: distanceInterval,
        onPosition: { onPosition.callAndForget($0) },
        onError: { onError.callAndForget($0) },
        onEnd: onEnd
      )
    }
  }

  func addHeadingListener(
    onHeading: any Callback<HeadingObject, Void>,
    onError: any Callback<String, Void>
  ) throws -> ListenerSubscription {
    guard CLLocationManager.headingAvailable() else {
      throw LocationFailure.unavailable.error("This device has no compass.")
    }
    return watch { onEnd in
      LocationWatcher(
        onHeading: { onHeading.callAndForget($0) },
        onError: { onError.callAndForget($0) },
        onEnd: onEnd
      )
    }
  }

  func reverseGeocode(latitude: Double, longitude: Double) throws -> any Promise<[GeocodedAddress]> {
    guard CLLocationCoordinate2DIsValid(CLLocationCoordinate2D(latitude: latitude, longitude: longitude)) else {
      throw LocationFailure.failed.error("\(latitude), \(longitude) isn't a valid coordinate.")
    }
    let location = CLLocation(latitude: latitude, longitude: longitude)
    return .async {
      do {
        let placemarks = try await CLGeocoder().reverseGeocodeLocation(location)
        return placemarks.map(Self.address)
      } catch let error as CLError where error.code == .geocodeFoundNoResult {
        // Nothing there (the open sea) isn't a failure.
        return []
      } catch {
        throw LocationFailure.from(error)
      }
    }
  }

  // MARK: Helpers

  private func watch(_ make: (_ onEnd: @escaping () -> Void) -> LocationWatcher) -> ListenerSubscription {
    let id = UUID()
    watchers[id] = make { [weak self] in self?.watchers.removeValue(forKey: id) }
    return ListenerSubscription(remove: .native { [weak self] in
      // Removal can come from the JavaScript thread; the manager belongs to the main one.
      DispatchQueue.main.async { self?.watchers[id]?.stop() }
    })
  }

  /// Location needs "While Using" or "Always", which Permissions asks for.
  private func ensureAuthorized() throws {
    switch manager.authorizationStatus {
    case .authorizedWhenInUse, .authorizedAlways:
      return
    case .notDetermined:
      throw LocationFailure.permissionDenied.error("Location access hasn't been asked for. Request location-foreground first.")
    default:
      // iOS reports "denied" when location services are off for the whole device.
      if !CLLocationManager.locationServicesEnabled() {
        throw LocationFailure.servicesDisabled.error("Location services are off. Turn them on in Settings › Privacy & Security.")
      }
      throw LocationFailure.permissionDenied.error("Location access is denied. Turn it on in Settings.")
    }
  }

  private static func address(_ placemark: CLPlacemark) -> GeocodedAddress {
    let formatted = placemark.postalAddress.map {
      CNPostalAddressFormatter.string(from: $0, style: .mailingAddress).replacingOccurrences(of: "\n", with: ", ")
    }
    return GeocodedAddress(
      name: placemark.name,
      streetNumber: placemark.subThoroughfare,
      street: placemark.thoroughfare,
      district: placemark.subLocality,
      city: placemark.locality,
      subregion: placemark.subAdministrativeArea,
      region: placemark.administrativeArea,
      postalCode: placemark.postalCode,
      country: placemark.country,
      isoCountryCode: placemark.isoCountryCode,
      timezone: placemark.timeZone?.identifier,
      formattedAddress: formatted
    )
  }
}
