internal import CoreLocation

extension CLLocation {
  /// Core Location marks unknown values with a negative accuracy, course or speed.
  func toLocationObject() -> LocationObject {
    let hasAltitude = verticalAccuracy > 0
    return LocationObject(
      coords: LocationCoords(
        latitude: coordinate.latitude,
        longitude: coordinate.longitude,
        altitude: hasAltitude ? ellipsoidalAltitude : nil,
        accuracy: horizontalAccuracy >= 0 ? horizontalAccuracy : nil,
        altitudeAccuracy: hasAltitude ? verticalAccuracy : nil,
        heading: course >= 0 ? course : nil,
        speed: speed >= 0 ? speed : nil
      ),
      timestamp: timestamp.timeIntervalSince1970 * 1000,
      // Only set for simulated or accessory fixes.
      mocked: sourceInformation?.isSimulatedBySoftware ?? false
    )
  }
}

extension CLHeading {
  func toHeadingObject() -> HeadingObject {
    HeadingObject(
      trueHeading: trueHeading >= 0 ? trueHeading : nil,
      magHeading: magneticHeading,
      accuracy: Self.accuracyLevel(headingAccuracy)
    )
  }

  /// Degrees of uncertainty on Android's 0–3 scale, as Expo converts them.
  private static func accuracyLevel(_ degrees: CLLocationDirection) -> Double {
    if degrees < 0 || degrees > 50 { return 0 }
    if degrees > 35 { return 1 }
    if degrees > 20 { return 2 }
    return 3
  }
}
