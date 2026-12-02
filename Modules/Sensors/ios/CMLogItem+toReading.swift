internal import CoreMotion

extension CMAccelerometerData {
  func toReading() -> AxisReading {
    AxisReading(x: acceleration.x, y: acceleration.y, z: acceleration.z, timestamp: timestamp)
  }
}

extension CMGyroData {
  func toReading() -> AxisReading {
    AxisReading(x: rotationRate.x, y: rotationRate.y, z: rotationRate.z, timestamp: timestamp)
  }
}

extension CMAltitudeData {
  /// CoreMotion reports kilopascals; the reading uses hectopascals.
  func toReading() -> BarometerReading {
    BarometerReading(pressure: pressure.doubleValue * 10, relativeAltitude: relativeAltitude.doubleValue, timestamp: timestamp)
  }
}
