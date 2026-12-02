internal import CoreMotion
internal import Foundation

/// The Motion & Fitness permission, which the barometer (`CMAltimeter`)
/// needs. A port of expo-sensors' `MotionPermissionRequester`.
enum MotionAuthorization {
  /// iOS terminates an app that touches motion data without this key, so
  /// without it the permission reads as denied and nothing is asked.
  static var hasUsageDescription: Bool {
    Bundle.main.object(forInfoDictionaryKey: "NSMotionUsageDescription") != nil
  }

  static var current: MotionPermission {
    guard hasUsageDescription else { return MotionPermission(status: .denied, canAskAgain: false) }
    switch CMAltimeter.authorizationStatus() {
    case .authorized: return MotionPermission(status: .granted, canAskAgain: false)
    case .denied, .restricted: return MotionPermission(status: .denied, canAskAgain: false)
    case .notDetermined: return MotionPermission(status: .undetermined, canAskAgain: true)
    @unknown default: return MotionPermission(status: .undetermined, canAskAgain: true)
    }
  }

  /// CoreMotion has no request API: the first pedometer query shows the
  /// prompt, and its handler runs once it's answered.
  static func request(_ completion: @escaping (MotionPermission) -> Void) {
    guard hasUsageDescription, CMAltimeter.authorizationStatus() == .notDetermined else {
      completion(current)
      return
    }
    let pedometer = CMPedometer()
    let now = Date()
    pedometer.queryPedometerData(from: now, to: now) { _, _ in
      pedometer.stopUpdates()
      completion(current)
    }
  }
}
