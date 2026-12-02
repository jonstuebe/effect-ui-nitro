internal import Foundation
internal import LocalAuthentication
internal import NitroModules

/// Biometric authentication with `LAContext`, ported from
/// expo-local-authentication. The host calls in on the main thread, and
/// results come back to it there too.
final class HybridBiometrics: HybridBiometricsSpec {
  /// The open prompt's context. `invalidate()` on it closes the prompt,
  /// which then fails with `appCancel`, so iOS can cancel as Android does.
  private var pending: LAContext?

  func hasHardware() throws -> Bool {
    let context = LAContext()
    var error: NSError?
    // Not enrolled or locked out still means the hardware is there.
    return context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error)
      || error?.code != LAError.biometryNotAvailable.rawValue
  }

  func isEnrolled() throws -> Bool {
    let context = LAContext()
    var error: NSError?
    // A lockout clears after the passcode is entered; the biometric is still enrolled.
    return context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error)
      || error?.code == LAError.biometryLockout.rawValue
  }

  func supportedAuthenticationTypes() throws -> [AuthenticationType] {
    let type = Self.biometryType()
    if type == .touchID { return [.fingerprint] }
    if type == .faceID { return [.facialrecognition] }
    // Optic ID (Vision Pro) reads the iris.
    if #available(iOS 17.0, *), type == .opticID { return [.iris] }
    return []
  }

  func getEnrolledLevel() throws -> SecurityLevel {
    let context = LAContext()
    // iOS has no weak biometrics: Face ID, Touch ID and Optic ID are all strong.
    if context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil) { return .biometricstrong }
    if context.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) { return .secret }
    return .none
  }

  func authenticate(options: AuthenticateOptions) throws -> any Promise<AuthenticateResult> {
    let promise = Promise___Biometrics__AuthenticateResult.pending()
    // One prompt at a time, as on Android.
    guard pending == nil else {
      promise.resolve(result: Self.failure(.appcancel, "Another authentication prompt is already open."))
      return promise
    }
    let biometricsOnly = options.disableDeviceFallback ?? false
    // Without NSFaceIDUsageDescription, a Face ID prompt crashes the app.
    if Self.biometryType() == .faceID, Bundle.main.object(forInfoDictionaryKey: "NSFaceIDUsageDescription") == nil {
      promise.resolve(result: Self.failure(.notavailable, "Add NSFaceIDUsageDescription to the app's Info.plist to use Face ID."))
      return promise
    }

    let context = LAContext()
    if let label = options.fallbackLabel { context.localizedFallbackTitle = label }
    if let label = options.cancelLabel { context.localizedCancelTitle = label }
    context.interactionNotAllowed = false
    pending = context
    let policy: LAPolicy = biometricsOnly ? .deviceOwnerAuthenticationWithBiometrics : .deviceOwnerAuthentication
    // An empty reason makes evaluatePolicy throw.
    let reason = options.promptMessage.flatMap { $0.isEmpty ? nil : $0 } ?? "Authenticate"
    context.evaluatePolicy(policy, localizedReason: reason) { [weak self] success, error in
      DispatchQueue.main.async {
        if self?.pending === context { self?.pending = nil }
        if success {
          promise.resolve(result: AuthenticateResult(success: true, error: nil, message: nil))
        } else {
          let error = error as NSError?
          promise.resolve(result: Self.failure(Self.code(error), error?.localizedDescription))
        }
      }
    }
    return promise
  }

  func cancelAuthenticate() throws {
    pending?.invalidate()
  }

  private static func biometryType() -> LABiometryType {
    let context = LAContext()
    // biometryType is only set once canEvaluatePolicy has run.
    _ = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
    return context.biometryType
  }

  private static func failure(_ error: AuthenticationError, _ message: String?) -> AuthenticateResult {
    AuthenticateResult(success: false, error: error, message: message)
  }

  private static func code(_ error: NSError?) -> AuthenticationError {
    guard let error, error.domain == LAErrorDomain else { return .unknown }
    switch LAError.Code(rawValue: error.code) {
    case .userCancel: return .usercancel
    case .systemCancel: return .systemcancel
    case .appCancel: return .appcancel
    case .userFallback: return .userfallback
    case .biometryNotEnrolled: return .notenrolled
    case .biometryNotAvailable: return .notavailable
    case .biometryLockout: return .lockout
    case .passcodeNotSet: return .passcodenotset
    case .authenticationFailed: return .authenticationfailed
    case .invalidContext: return .invalidcontext
    case .notInteractive: return .notavailable
    default: return .unknown
    }
  }
}
