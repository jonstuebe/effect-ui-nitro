internal import CoreMotion

extension CMAttitudeReferenceFrame {
  /// North-referenced when the device has a magnetometer, as expo-sensors
  /// does, so `rotation.alpha` is a compass heading.
  static var preferred: CMAttitudeReferenceFrame {
    CMMotionManager.availableAttitudeReferenceFrames().contains(.xMagneticNorthZVertical)
      ? .xMagneticNorthZVertical
      : .xArbitraryCorrectedZVertical
  }
}
