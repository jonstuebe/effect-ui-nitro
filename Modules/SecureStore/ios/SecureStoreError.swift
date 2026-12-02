internal import Foundation
internal import Security

/// A failure whose message starts with a bracketed code, which the
/// JavaScript side reads to tell failures apart (see SecureStore.nitro.ts).
///
/// Nitro builds the JS error's message with `String(describing:)` (see
/// `Error.toCpp()` in NitroModules), so `description` must carry the
/// bracketed form, not only `errorDescription`.
struct SecureStoreError: Error, LocalizedError, CustomStringConvertible {
  let code: String
  let message: String

  var description: String { "[\(code)] \(message)" }
  var errorDescription: String? { description }

  static func invalidKey() -> SecureStoreError {
    SecureStoreError(code: "InvalidKey", message: "Keys must not be empty and may only contain letters, digits, \".\", \"-\" and \"_\".")
  }

  static func unavailable(_ message: String) -> SecureStoreError {
    SecureStoreError(code: "AuthenticationUnavailable", message: message)
  }

  /// A Keychain status, with the system's own description of it.
  static func keychain(_ status: OSStatus) -> SecureStoreError {
    let description = SecCopyErrorMessageString(status, nil) as String? ?? "Keychain error \(status)."
    switch status {
    case errSecUserCanceled:
      return SecureStoreError(code: "AuthenticationCancelled", message: description)
    case errSecAuthFailed:
      return SecureStoreError(code: "AuthenticationFailed", message: description)
    case errSecInteractionNotAllowed:
      return SecureStoreError(code: "Failed", message: "The entry can't be read while the device is locked. (\(description))")
    default:
      return SecureStoreError(code: "Failed", message: "\(description) (\(status))")
    }
  }
}
