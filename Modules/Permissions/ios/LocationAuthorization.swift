internal import CoreLocation
internal import Foundation
internal import NitroModules
internal import UIKit

/// Location authorization through one `CLLocationManager`, which has to live
/// on the main thread (where the host calls in) for its delegate to be called.
///
/// Background ("Always") is an upgrade from "While Using". iOS shows that
/// upgrade prompt once, and says nothing when it doesn't show it, so the
/// request also ends when the app becomes active again after a prompt, or
/// when no prompt covered the app shortly after asking.
final class LocationAuthorization: NSObject, CLLocationManagerDelegate {
  private let manager = CLLocationManager()
  private var pending: (promise: Promise___Permissions__NativePermissionResponse, background: Bool)?
  private var observers: [any NSObjectProtocol] = []
  /// Whether a prompt made the app inactive since the request.
  private var prompted = false
  /// iOS only ever offers the upgrade to Always once.
  private static let askedBackgroundKey = "app.permissions.askedLocationBackground"

  override init() {
    super.init()
    manager.delegate = self
  }

  var foregroundGranted: Bool {
    let status = manager.authorizationStatus
    return status == .authorizedWhenInUse || status == .authorizedAlways
  }

  func response(background: Bool) -> NativePermissionResponse {
    let granted: PermissionStatus = manager.accuracyAuthorization == .reducedAccuracy ? .limited : .granted
    switch manager.authorizationStatus {
    case .notDetermined:
      return NativePermissionResponse(status: .undetermined, canAskAgain: true)
    case .authorizedAlways:
      return NativePermissionResponse(status: granted, canAskAgain: true)
    case .authorizedWhenInUse:
      guard background else { return NativePermissionResponse(status: granted, canAskAgain: true) }
      // Not yet asked for Always: the upgrade prompt is still to come.
      return UserDefaults.standard.bool(forKey: Self.askedBackgroundKey)
        ? NativePermissionResponse(status: .denied, canAskAgain: false)
        : NativePermissionResponse(status: .undetermined, canAskAgain: true)
    default:
      return NativePermissionResponse(status: .denied, canAskAgain: false)
    }
  }

  func requestForeground() -> any Promise<NativePermissionResponse> {
    guard manager.authorizationStatus == .notDetermined else { return .resolved(with: response(background: false)) }
    let promise = start(background: false)
    manager.requestWhenInUseAuthorization()
    return promise
  }

  func requestBackground() -> any Promise<NativePermissionResponse> {
    let defaults = UserDefaults.standard
    guard manager.authorizationStatus == .authorizedWhenInUse, !defaults.bool(forKey: Self.askedBackgroundKey) else {
      return .resolved(with: response(background: true))
    }
    defaults.set(true, forKey: Self.askedBackgroundKey)
    let promise = start(background: true)
    prompted = false
    let center = NotificationCenter.default
    observers = [
      center.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { [weak self] _ in
        self?.prompted = true
      },
      // "Keep Only While Using" changes nothing, so no delegate call: the
      // prompt closing is the answer.
      center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
        self?.finish()
      },
    ]
    manager.requestAlwaysAuthorization()
    // iOS may decline to show the prompt at all (after "Allow Once", say).
    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
      guard let self, !self.prompted else { return }
      self.finish()
    }
    return promise
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    // Also called once when the manager is created; only an answer ends a request.
    guard manager.authorizationStatus != .notDetermined else { return }
    finish()
  }

  private func start(background: Bool) -> Promise___Permissions__NativePermissionResponse {
    let promise = Promise___Permissions__NativePermissionResponse.pending()
    pending = (promise, background)
    return promise
  }

  private func finish() {
    guard let request = pending else { return }
    pending = nil
    observers.forEach(NotificationCenter.default.removeObserver)
    observers = []
    request.promise.resolve(result: response(background: request.background))
  }
}
