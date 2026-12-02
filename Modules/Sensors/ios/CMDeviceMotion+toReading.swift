internal import CoreMotion

/// Standard gravity in m/s², as expo-sensors and Android use.
private let standardGravity = 9.80665

extension CMDeviceMotion {
  /// CoreMotion reports acceleration in g and rotation rate in radians per
  /// second; the reading uses m/s² and degrees per second, as Expo does.
  func toReading() -> DeviceMotionReading {
    let user = Vector3(
      x: userAcceleration.x * standardGravity,
      y: userAcceleration.y * standardGravity,
      z: userAcceleration.z * standardGravity
    )
    let down = Vector3(x: gravity.x * standardGravity, y: gravity.y * standardGravity, z: gravity.z * standardGravity)
    let degrees = 180 / Double.pi
    return DeviceMotionReading(
      acceleration: user,
      gravity: down,
      accelerationIncludingGravity: Vector3(x: user.x + down.x, y: user.y + down.y, z: user.z + down.z),
      rotation: Rotation(alpha: attitude.yaw, beta: attitude.pitch, gamma: attitude.roll),
      rotationRate: Rotation(alpha: rotationRate.z * degrees, beta: rotationRate.x * degrees, gamma: rotationRate.y * degrees),
      timestamp: timestamp
    )
  }
}
