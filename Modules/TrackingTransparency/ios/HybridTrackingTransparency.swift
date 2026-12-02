internal import AdSupport
internal import AppTrackingTransparency
internal import Foundation
internal import NitroModules
internal import UIKit

/// App Tracking Transparency, as expo-tracking-transparency does it:
/// `ATTrackingManager` for the permission, `ASIdentifierManager` for the IDFA.
/// Like the rest of the app's UIKit code, the methods run on the main thread,
/// where the host calls them.
final class HybridTrackingTransparency: HybridTrackingTransparencySpec {
  /// One request at a time, as the Permissions module: a second would wait on
  /// the same prompt, and one shows at a time.
  private var requesting = false
  private var activeObserver: (any NSObjectProtocol)?

  var hasPrompt: Bool { true }

  func getPermission() throws -> any Promise<NativeTrackingResponse> {
    .resolved(with: Self.response(ATTrackingManager.trackingAuthorizationStatus))
  }

  func requestPermission() throws -> any Promise<NativeTrackingResponse> {
    // iOS ends the app if it prompts without one.
    guard Bundle.main.object(forInfoDictionaryKey: "NSUserTrackingUsageDescription") != nil else {
      throw RuntimeError("This app's Info.plist has no NSUserTrackingUsageDescription, which iOS requires before asking to track.")
    }
    guard !requesting else { throw RuntimeError("A tracking request is already open.") }
    requesting = true

    let promise = Promise___TrackingTransparency__NativeTrackingResponse.pending()
    whenActive { [weak self] in
      ATTrackingManager.requestTrackingAuthorization { status in
        DispatchQueue.main.async {
          self?.requesting = false
          promise.resolve(result: Self.response(status))
        }
      }
    }
    return promise
  }

  func getAdvertisingId() throws -> any Promise<String> {
    // All zeros unless tracking is granted; JavaScript reads that as no ID.
    .resolved(with: ASIdentifierManager.shared().advertisingIdentifier.uuidString)
  }

  /// iOS only shows the prompt while the app is active: asked during launch,
  /// or while a system alert covers the app, it answers `notDetermined` at
  /// once without prompting. Expo waits for the app to become active, and so
  /// do we.
  private func whenActive(_ run: @escaping () -> Void) {
    if UIApplication.shared.applicationState == .active { return run() }
    activeObserver = NotificationCenter.default.addObserver(
      forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
    ) { [weak self] _ in
      if let observer = self?.activeObserver { NotificationCenter.default.removeObserver(observer) }
      self?.activeObserver = nil
      run()
    }
  }

  deinit {
    if let activeObserver { NotificationCenter.default.removeObserver(activeObserver) }
  }

  private static func response(_ status: ATTrackingManager.AuthorizationStatus) -> NativeTrackingResponse {
    switch status {
    case .authorized: NativeTrackingResponse(status: .granted, canAskAgain: true)
    // Denied by the person, or restricted (parental controls, a managed
    // device, or "Allow Apps to Request to Track" off): no prompt either way.
    case .denied, .restricted: NativeTrackingResponse(status: .denied, canAskAgain: false)
    default: NativeTrackingResponse(status: .undetermined, canAskAgain: true)
    }
  }
}
