extension SensorType {
  /// How error messages name the sensor.
  var displayName: String {
    switch self {
    case .accelerometer: return "accelerometer"
    case .gyroscope: return "gyroscope"
    case .magnetometer: return "magnetometer"
    case .barometer: return "barometer"
    case .deviceMotion: return "device motion sensors"
    }
  }
}
