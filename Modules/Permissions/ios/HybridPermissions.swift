internal import AVFoundation
internal import CoreLocation
internal import Foundation
internal import NitroModules
internal import Photos
internal import UIKit
internal import UserNotifications

/// Runtime permissions through each framework's own authorization API, as
/// Expo's permission requesters do: AVFoundation for capture, Photos for the
/// library, Core Location, and UserNotifications.
///
/// iOS prompts once per permission. After any answer, `canAskAgain` is false
/// when it was denied, and the person can only change it in Settings.
final class HybridPermissions: HybridPermissionsSpec {
  private let location = LocationAuthorization()
  private let lock = NSLock()
  /// One request at a time: iOS shows one prompt at a time, and a second
  /// request for the same permission would never see an answer.
  private var requesting = false
  private var listeners: [UUID: any Callback<(), Void>] = [:]
  private var observer: (any NSObjectProtocol)?

  override init() throws {
    try super.init()
    // Settings changes come back as the app becomes active again. So do
    // system prompts closing; JavaScript skips reports that didn't change.
    observer = NotificationCenter.default.addObserver(
      forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
    ) { [weak self] _ in self?.reportForeground() }
  }

  deinit {
    if let observer { NotificationCenter.default.removeObserver(observer) }
  }

  func getPermission(kind: PermissionKind) throws -> any Promise<NativePermissionResponse> {
    switch kind {
    case .notifications:
      return .async { Self.notificationResponse(await UNUserNotificationCenter.current().notificationSettings()) }
    case .locationForeground, .locationBackground:
      return .resolved(with: location.response(background: kind == .locationBackground))
    default:
      return .resolved(with: try Self.currentResponse(kind))
    }
  }

  func requestPermission(kind: PermissionKind) throws -> any Promise<NativePermissionResponse> {
    if let key = Self.usageDescriptionKey(kind), Bundle.main.object(forInfoDictionaryKey: key) == nil {
      // iOS ends the app if it prompts without one.
      throw RuntimeError("This app's Info.plist has no \(key), which iOS requires before asking for \(kind).")
    }
    if kind == .locationBackground && !location.foregroundGranted {
      throw RuntimeError("Ask for location-foreground first: background location is an upgrade from it.")
    }
    try begin()
    let promise: any Promise<NativePermissionResponse>
    switch kind {
    case .camera, .microphone:
      let media: AVMediaType = kind == .camera ? .video : .audio
      promise = .async {
        _ = await AVCaptureDevice.requestAccess(for: media)
        return try Self.currentResponse(kind)
      }
    case .mediaLibrary, .mediaLibraryWriteOnly:
      let level: PHAccessLevel = kind == .mediaLibrary ? .readWrite : .addOnly
      promise = .async { Self.photosResponse(await PHPhotoLibrary.requestAuthorization(for: level)) }
    case .notifications:
      promise = .async {
        let center = UNUserNotificationCenter.current()
        // Throws only for a misconfigured app; a refusal is `false`.
        // Nitro reads an error's message with `String(describing:)`, which for
        // an NSError is its debug dump; RuntimeError carries the readable one.
        do {
          _ = try await center.requestAuthorization(options: [.alert, .badge, .sound])
        } catch {
          throw RuntimeError(error.localizedDescription)
        }
        return Self.notificationResponse(await center.notificationSettings())
      }
    case .locationForeground:
      promise = location.requestForeground()
    case .locationBackground:
      promise = location.requestBackground()
    }
    let end: @Sendable () -> Void = { [weak self] in self?.end() }
    promise.addOnResolvedListener { _ in end() }
    promise.addOnRejectedListener { _ in end() }
    return promise
  }

  func openSettings() throws -> any Promise<Void> {
    guard let url = URL(string: UIApplication.openSettingsURLString) else {
      throw RuntimeError("This iOS version has no Settings URL.")
    }
    let promise = Promise_void.pending()
    UIApplication.shared.open(url) { opened in
      if opened { promise.resolve() } else { promise.reject(error: RuntimeError("Settings didn't open.")) }
    }
    return promise
  }

  func addForegroundListener(listener: any Callback<(), Void>) throws -> ListenerSubscription {
    let id = UUID()
    lock.withLock { listeners[id] = listener }
    return ListenerSubscription(remove: .native { [weak self] in
      guard let self else { return }
      _ = self.lock.withLock { self.listeners.removeValue(forKey: id) }
    })
  }

  private func reportForeground() {
    // Call outside the lock: a listener may remove itself.
    let current = lock.withLock { Array(listeners.values) }
    for listener in current { listener.callAndForget() }
  }

  private func begin() throws {
    let busy = lock.withLock {
      defer { requesting = true }
      return requesting
    }
    if busy { throw RuntimeError("A permission request is already open.") }
  }

  private func end() {
    lock.withLock { requesting = false }
  }

  // MARK: Status mapping

  /// The Info.plist key iOS requires before it prompts. Notifications need none.
  private static func usageDescriptionKey(_ kind: PermissionKind) -> String? {
    switch kind {
    case .camera: "NSCameraUsageDescription"
    case .microphone: "NSMicrophoneUsageDescription"
    case .mediaLibrary: "NSPhotoLibraryUsageDescription"
    case .mediaLibraryWriteOnly: "NSPhotoLibraryAddUsageDescription"
    case .locationForeground: "NSLocationWhenInUseUsageDescription"
    case .locationBackground: "NSLocationAlwaysAndWhenInUseUsageDescription"
    case .notifications: nil
    }
  }

  /// The kinds whose status is a synchronous read.
  private static func currentResponse(_ kind: PermissionKind) throws -> NativePermissionResponse {
    switch kind {
    case .camera: captureResponse(AVCaptureDevice.authorizationStatus(for: .video))
    case .microphone: captureResponse(AVCaptureDevice.authorizationStatus(for: .audio))
    case .mediaLibrary: photosResponse(PHPhotoLibrary.authorizationStatus(for: .readWrite))
    case .mediaLibraryWriteOnly: photosResponse(PHPhotoLibrary.authorizationStatus(for: .addOnly))
    default: throw RuntimeError("\(kind) has no synchronous status.")
    }
  }

  private static func captureResponse(_ status: AVAuthorizationStatus) -> NativePermissionResponse {
    switch status {
    case .notDetermined: NativePermissionResponse(status: .undetermined, canAskAgain: true)
    case .authorized: NativePermissionResponse(status: .granted, canAskAgain: true)
    default: NativePermissionResponse(status: .denied, canAskAgain: false)
    }
  }

  private static func photosResponse(_ status: PHAuthorizationStatus) -> NativePermissionResponse {
    switch status {
    case .notDetermined: NativePermissionResponse(status: .undetermined, canAskAgain: true)
    case .authorized: NativePermissionResponse(status: .granted, canAskAgain: true)
    // The person picked some photos. Asking again doesn't prompt; the system
    // offers to change the selection when the library is next opened.
    case .limited: NativePermissionResponse(status: .limited, canAskAgain: true)
    default: NativePermissionResponse(status: .denied, canAskAgain: false)
    }
  }

  private static func notificationResponse(_ settings: UNNotificationSettings) -> NativePermissionResponse {
    switch settings.authorizationStatus {
    case .notDetermined: NativePermissionResponse(status: .undetermined, canAskAgain: true)
    case .denied: NativePermissionResponse(status: .denied, canAskAgain: false)
    // Delivered quietly, to Notification Center only, until the person keeps them.
    case .provisional: NativePermissionResponse(status: .limited, canAskAgain: true)
    default: NativePermissionResponse(status: .granted, canAskAgain: true)
    }
  }
}
