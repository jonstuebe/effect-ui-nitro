internal import CoreLocation
internal import Foundation

/// One position or heading listener, with its own manager so its accuracy
/// and distance filter don't affect other listeners. Lives on the main thread.
final class LocationWatcher: NSObject, CLLocationManagerDelegate {
  private let manager = CLLocationManager()
  private let minInterval: TimeInterval
  private var lastSent: Date?
  private var onPosition: ((LocationObject) -> Void)?
  private var onHeading: ((HeadingObject) -> Void)?
  private var onError: ((String) -> Void)?
  private let onEnd: () -> Void

  /// Watches position. Core Location has no time interval, so fixes closer
  /// together than `timeIntervalMs` are dropped here, as Android drops them.
  init(
    accuracy: LocationAccuracy,
    timeIntervalMs: Double,
    distanceInterval: Double,
    onPosition: @escaping (LocationObject) -> Void,
    onError: @escaping (String) -> Void,
    onEnd: @escaping () -> Void
  ) {
    minInterval = max(timeIntervalMs, 0) / 1000
    self.onPosition = onPosition
    self.onError = onError
    self.onEnd = onEnd
    super.init()
    manager.desiredAccuracy = accuracy.desiredAccuracy
    manager.distanceFilter = distanceInterval > 0 ? distanceInterval : kCLDistanceFilterNone
    manager.delegate = self
    manager.startUpdatingLocation()
  }

  /// Watches the compass.
  init(onHeading: @escaping (HeadingObject) -> Void, onError: @escaping (String) -> Void, onEnd: @escaping () -> Void) {
    minInterval = 0
    self.onHeading = onHeading
    self.onError = onError
    self.onEnd = onEnd
    super.init()
    manager.headingFilter = 1
    manager.delegate = self
    manager.startUpdatingHeading()
    // `trueHeading` is only valid while the same manager also updates location.
    let status = manager.authorizationStatus
    if status == .authorizedWhenInUse || status == .authorizedAlways {
      manager.desiredAccuracy = kCLLocationAccuracyKilometer
      manager.startUpdatingLocation()
    }
  }

  func stop() {
    guard onError != nil else { return }
    onPosition = nil
    onHeading = nil
    onError = nil
    manager.stopUpdatingLocation()
    manager.stopUpdatingHeading()
    manager.delegate = nil
    onEnd()
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard let onPosition, let location = locations.last else { return }
    if let lastSent, location.timestamp.timeIntervalSince(lastSent) < minInterval * 0.9 { return }
    lastSent = location.timestamp
    onPosition(location.toLocationObject())
  }

  func locationManager(_ manager: CLLocationManager, didUpdateHeading newHeading: CLHeading) {
    onHeading?(newHeading.toHeadingObject())
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: any Error) {
    // A transient miss: Core Location keeps trying.
    if (error as NSError).domain == kCLErrorDomain, (error as NSError).code == CLError.Code.locationUnknown.rawValue {
      return
    }
    let onError = onError
    stop()
    onError?(LocationFailure.message(for: error))
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    // Turned off in Settings while watching: Core Location goes quiet rather than failing.
    guard onPosition != nil else { return }
    switch manager.authorizationStatus {
    case .denied, .restricted:
      let onError = onError
      stop()
      onError?(LocationFailure.permissionDenied.message("Location access was turned off."))
    default:
      break
    }
  }
}
