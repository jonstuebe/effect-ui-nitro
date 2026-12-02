internal import Foundation
internal import NitroModules

/// Encrypted key-value storage in the Keychain, after expo-secure-store.
///
/// Calls run on one serial queue, off the main thread: a read of an entry
/// that requires authentication blocks until the person answers the prompt.
final class HybridSecureStore: HybridSecureStoreSpec {
  private let queue = DispatchQueue(label: "app.securestore")

  func getItem(key: String, options: SecureStoreOptions) throws -> any Promise<String?> {
    try Self.validate(key)
    return Promise_swift__Optional_swift__String_.parallel(queue) {
      try SecureStoreKeychain.get(key: key, options: options)
    }
  }

  func setItem(key: String, value: String, options: SecureStoreOptions) throws -> any Promise<Void> {
    try Self.validate(key)
    return Promise_void.parallel(queue) {
      try SecureStoreKeychain.set(key: key, value: value, options: options)
    }
  }

  func deleteItem(key: String, options: SecureStoreOptions) throws -> any Promise<Void> {
    try Self.validate(key)
    return Promise_void.parallel(queue) {
      try SecureStoreKeychain.delete(key: key, options: options)
    }
  }

  func canUseBiometricAuthentication() throws -> Bool {
    SecureStoreKeychain.canUseBiometrics()
  }

  func canUseDeviceCredentialsAuthentication() throws -> Bool {
    SecureStoreKeychain.canUseDeviceCredentials()
  }

  /// Expo's rule: not empty, and only letters, digits, ".", "-" and "_".
  private static func validate(_ key: String) throws {
    guard !key.isEmpty, key.range(of: "^[A-Za-z0-9._-]+$", options: .regularExpression) != nil else {
      throw SecureStoreError.invalidKey()
    }
  }
}
