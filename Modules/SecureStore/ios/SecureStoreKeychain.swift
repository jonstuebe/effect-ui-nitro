internal import Foundation
internal import LocalAuthentication
internal import Security

/// Generic-password Keychain items, laid out as expo-secure-store lays them
/// out: service `<keychainService>:<suffix>` with one suffix per
/// authentication method, and the key as the account.
///
/// Each method gets its own service because an item's access control can't
/// be changed in place: writing with a different method adds a new item and
/// deletes the others.
enum SecureStoreKeychain {
  /// Reads try `none` first, so an entry without authentication never prompts.
  static let methods: [AuthenticationMethod] = [.none, .biometry, .devicecredentials]

  static func get(key: String, options: SecureStoreOptions) throws -> String? {
    for method in methods {
      var query = baseQuery(key: key, options: options, method: method)
      query[kSecMatchLimit as String] = kSecMatchLimitOne
      query[kSecReturnData as String] = kCFBooleanTrue
      if let context = promptContext(options) {
        query[kSecUseAuthenticationContext as String] = context
      }
      var item: CFTypeRef?
      let status = SecItemCopyMatching(query as CFDictionary, &item)
      switch status {
      case errSecSuccess:
        guard let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
      case errSecItemNotFound:
        continue
      default:
        throw SecureStoreError.keychain(status)
      }
    }
    return nil
  }

  static func set(key: String, value: String, options: SecureStoreOptions) throws {
    let method = options.requireAuthentication ?? .none
    try assertCanAuthenticate(method)

    var item = baseQuery(key: key, options: options, method: method)
    item[kSecValueData as String] = Data(value.utf8)
    if let flags = accessControlFlags(method) {
      item[kSecAttrAccessControl as String] = try accessControl(flags, options: options)
    } else {
      item[kSecAttrAccessible as String] = accessible(options)
    }

    let status = SecItemAdd(item as CFDictionary, nil)
    switch status {
    case errSecSuccess:
      // The key now lives under this method's service; drop it from the others.
      for other in methods where other != method {
        SecItemDelete(baseQuery(key: key, options: options, method: other) as CFDictionary)
      }
    case errSecDuplicateItem:
      try update(key: key, value: value, options: options, method: method)
    default:
      throw SecureStoreError.keychain(status)
    }
  }

  static func delete(key: String, options: SecureStoreOptions) throws {
    // Delete under every method before reporting a failure, so one failing
    // item can't leave the others behind.
    let statuses = methods.map { SecItemDelete(baseQuery(key: key, options: options, method: $0) as CFDictionary) }
    if let failure = statuses.first(where: { $0 != errSecSuccess && $0 != errSecItemNotFound }) {
      throw SecureStoreError.keychain(failure)
    }
  }

  static func canUseBiometrics() -> Bool {
    LAContext().canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
  }

  static func canUseDeviceCredentials() -> Bool {
    LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)
  }

  private static func update(key: String, value: String, options: SecureStoreOptions, method: AuthenticationMethod) throws {
    var query = baseQuery(key: key, options: options, method: method)
    if let context = promptContext(options) {
      query[kSecUseAuthenticationContext as String] = context
    }
    var changes: [String: Any] = [kSecValueData as String: Data(value.utf8)]
    // An update keeps the item's accessibility unless the caller gives one.
    if options.keychainAccessible != nil {
      if let flags = accessControlFlags(method) {
        changes[kSecAttrAccessControl as String] = try accessControl(flags, options: options)
      } else {
        changes[kSecAttrAccessible as String] = accessible(options)
      }
    }
    let status = SecItemUpdate(query as CFDictionary, changes as CFDictionary)
    guard status == errSecSuccess else { throw SecureStoreError.keychain(status) }
  }

  /// Without biometrics or a passcode the Keychain can't protect the item,
  /// and iOS crashes a Face ID prompt the app has no usage string for.
  private static func assertCanAuthenticate(_ method: AuthenticationMethod) throws {
    switch method {
    case .none:
      return
    case .biometry:
      let context = LAContext()
      guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil) else {
        throw SecureStoreError.unavailable("No biometrics are set up on this device.")
      }
      if context.biometryType == .faceID, Bundle.main.object(forInfoDictionaryKey: "NSFaceIDUsageDescription") == nil {
        throw SecureStoreError.unavailable("Add NSFaceIDUsageDescription to the app's Info.plist to use Face ID.")
      }
    case .devicecredentials:
      guard canUseDeviceCredentials() else {
        throw SecureStoreError.unavailable("This device has no passcode set.")
      }
    }
  }

  /// The prompt's message travels on an LAContext; without one the system uses its own.
  private static func promptContext(_ options: SecureStoreOptions) -> LAContext? {
    guard let prompt = options.authenticationPrompt else { return nil }
    let context = LAContext()
    context.localizedReason = prompt
    return context
  }

  private static func baseQuery(key: String, options: SecureStoreOptions, method: AuthenticationMethod) -> [String: Any] {
    let account = Data(key.utf8)
    return [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "\(options.keychainService ?? "app"):\(serviceSuffix(method))",
      kSecAttrGeneric as String: account,
      kSecAttrAccount as String: account,
    ]
  }

  private static func serviceSuffix(_ method: AuthenticationMethod) -> String {
    switch method {
    case .none: return "no-auth"
    case .biometry: return "auth"
    case .devicecredentials: return "auth-deviceCredentials"
    }
  }

  private static func accessControlFlags(_ method: AuthenticationMethod) -> SecAccessControlCreateFlags? {
    switch method {
    case .none: return nil
    // Invalidated when the enrolled faces or fingers change, as in Expo.
    case .biometry: return .biometryCurrentSet
    case .devicecredentials: return .userPresence
    }
  }

  private static func accessControl(_ flags: SecAccessControlCreateFlags, options: SecureStoreOptions) throws -> SecAccessControl {
    var error: Unmanaged<CFError>?
    guard let control = SecAccessControlCreateWithFlags(kCFAllocatorDefault, accessible(options), flags, &error) else {
      let reason = error.map { CFErrorCopyDescription($0.takeRetainedValue()) as String } ?? "unknown error"
      throw SecureStoreError(code: "Failed", message: "Couldn't create the entry's access control: \(reason)")
    }
    return control
  }

  private static func accessible(_ options: SecureStoreOptions) -> CFString {
    switch options.keychainAccessible ?? .whenunlocked {
    case .afterfirstunlock: return kSecAttrAccessibleAfterFirstUnlock
    case .afterfirstunlockthisdeviceonly: return kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    case .always: return kSecAttrAccessibleAlways
    case .whenpasscodesetthisdeviceonly: return kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly
    case .alwaysthisdeviceonly: return kSecAttrAccessibleAlwaysThisDeviceOnly
    case .whenunlocked: return kSecAttrAccessibleWhenUnlocked
    case .whenunlockedthisdeviceonly: return kSecAttrAccessibleWhenUnlockedThisDeviceOnly
    }
  }
}
