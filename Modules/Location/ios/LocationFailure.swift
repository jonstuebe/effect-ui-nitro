internal import CoreLocation
internal import Foundation
internal import NitroModules

/// The codes JavaScript turns into typed errors. A rejection's message starts
/// with one in brackets: `[timeout] No fix arrived within 5000 ms.`
enum LocationFailure: String {
  case permissionDenied = "permission-denied"
  case servicesDisabled = "services-disabled"
  case timeout
  case unavailable
  case failed

  func error(_ message: String) -> RuntimeError {
    RuntimeError("[\(rawValue)] \(message)")
  }

  func message(_ message: String) -> String {
    "[\(rawValue)] \(message)"
  }

  static func from(_ error: any Error) -> RuntimeError {
    RuntimeError(message(for: error))
  }

  /// Core Location's errors, by what the person can do about them.
  static func message(for error: any Error) -> String {
    let code = (error as NSError).domain == kCLErrorDomain ? CLError.Code(rawValue: (error as NSError).code) : nil
    switch code {
    case .denied:
      return permissionDenied.message("Location access is denied. Ask for location-foreground, or turn it on in Settings.")
    case .locationUnknown:
      return unavailable.message("The device couldn't work out where it is.")
    case .network:
      return failed.message("The network is unavailable.")
    default:
      return failed.message(error.localizedDescription)
    }
  }
}
