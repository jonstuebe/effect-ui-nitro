internal import CoreLocation

extension LocationAccuracy {
  /// Expo's mapping of its `Accuracy` values.
  var desiredAccuracy: CLLocationAccuracy {
    switch self {
    case .lowest: kCLLocationAccuracyThreeKilometers
    case .low: kCLLocationAccuracyKilometer
    case .balanced: kCLLocationAccuracyHundredMeters
    case .high: kCLLocationAccuracyNearestTenMeters
    case .highest: kCLLocationAccuracyBest
    case .bestForNavigation: kCLLocationAccuracyBestForNavigation
    }
  }
}
