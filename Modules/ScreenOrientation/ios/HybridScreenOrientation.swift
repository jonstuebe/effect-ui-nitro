internal import Foundation
internal import NitroModules
internal import UIKit

/// Reads, locks and watches the interface orientation. A port of
/// expo-screen-orientation's iOS module without its root view controller:
/// the lock is the mask `ScreenOrientationDelegate` hands UIKit through the
/// app's delegates, then `setNeedsUpdateOfSupportedInterfaceOrientations` and
/// `requestGeometryUpdate` make UIKit apply it now.
///
/// Changes come from the window scenes' `effectiveGeometry`, which is KVO
/// compliant and settles once a rotation ends, nudged by
/// `UIDevice.orientationDidChangeNotification`. Everything runs on the main queue.
final class HybridScreenOrientation: HybridScreenOrientationSpec {
  private var listeners: [UUID: any Callback<OrientationState, Void>] = [:]
  private var geometryObservations: [ObjectIdentifier: NSKeyValueObservation] = [:]
  private var observers: [any NSObjectProtocol] = []
  private var lastReported: OrientationState?

  override init() throws {
    try super.init()
    onMain { [self] in
      // A JS reload drops the previous object; the new app starts unlocked, as Android does.
      if ScreenOrientationDelegate.lockMask != nil { apply(lock: .default, mask: nil) }
      UIDevice.current.beginGeneratingDeviceOrientationNotifications()
      let center = NotificationCenter.default
      observers = [
        center.addObserver(forName: UIDevice.orientationDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
          self?.report()
        },
        center.addObserver(forName: UIScene.willConnectNotification, object: nil, queue: .main) { [weak self] notification in
          if let scene = notification.object as? UIWindowScene { self?.observe(scene) }
        },
      ]
      for case let scene as UIWindowScene in UIApplication.shared.connectedScenes { observe(scene) }
    }
  }

  deinit {
    let observers = observers
    DispatchQueue.main.async {
      for observer in observers { NotificationCenter.default.removeObserver(observer) }
      UIDevice.current.endGeneratingDeviceOrientationNotifications()
    }
  }

  func getState() throws -> any Promise<OrientationState> {
    .parallel(.main) { [self] in state() }
  }

  func lock(lock: OrientationLock) throws -> any Promise<Void> {
    .parallel(.main) { [self] in
      guard let requested = mask(for: lock) else {
        throw RuntimeError("\"\(lock)\" can be read back but isn't a lock to apply.")
      }
      guard isSupported(lock) else {
        throw RuntimeError(unsupportedReason(lock))
      }
      guard ScreenOrientationDelegate.isInstalled else {
        throw RuntimeError(
          "The app's delegates don't ask ScreenOrientationDelegate for orientations, so a lock can't hold. "
            + "Return ScreenOrientationDelegate.supportedInterfaceOrientations from the SceneDelegate and AppDelegate.")
      }
      // `all` and `default` both allow the Info.plist's set; only `default` reads back as unlocked.
      apply(lock: lock, mask: lock == .default ? nil : requested.intersection(ScreenOrientationDelegate.infoPlistMask))
    }
  }

  func supportsLock(lock: OrientationLock) throws -> any Promise<Bool> {
    .parallel(.main) { [self] in isSupported(lock) }
  }

  func addChangeListener(listener: any Callback<OrientationState, Void>) throws -> ListenerSubscription {
    let id = UUID()
    onMain { self.listeners[id] = listener }
    return ListenerSubscription(remove: .native { [weak self] in
      self?.onMain { _ = self?.listeners.removeValue(forKey: id) }
    })
  }

  // MARK: - Locking (main queue only)

  private func apply(lock: OrientationLock, mask: UIInterfaceOrientationMask?) {
    ScreenOrientationDelegate.lock = lock
    ScreenOrientationDelegate.lockMask = mask
    let allowed = ScreenOrientationDelegate.supportedInterfaceOrientations
    for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
      for window in scene.windows {
        var controller = window.rootViewController
        while let current = controller {
          current.setNeedsUpdateOfSupportedInterfaceOrientations()
          controller = current.presentedViewController
        }
      }
      // Turns the screen to an allowed orientation when the current one isn't.
      scene.requestGeometryUpdate(.iOS(interfaceOrientations: allowed)) { error in
        // A resizable scene (iPad multitasking, iPhone Mirroring) treats the lock as a preference.
        print("ScreenOrientation: the system didn't rotate for the lock: \(error.localizedDescription)")
      }
    }
    report()
  }

  /// The mask a lock asks for, `nil` for the values that only read back.
  private func mask(for lock: OrientationLock) -> UIInterfaceOrientationMask? {
    switch lock {
    case .default: return ScreenOrientationDelegate.infoPlistMask
    case .all: return .all
    case .portrait: return [.portrait, .portraitUpsideDown]
    case .portraitup: return .portrait
    case .portraitdown: return .portraitUpsideDown
    case .landscape: return .landscape
    case .landscapeleft: return .landscapeLeft
    case .landscaperight: return .landscapeRight
    case .other, .unknown: return nil
    }
  }

  private func isSupported(_ lock: OrientationLock) -> Bool {
    guard let mask = mask(for: lock) else { return false }
    let allowed = ScreenOrientationDelegate.infoPlistMask
    if isResizablePad {
      // UIKit ignores the lock for an iPad app that can multitask; only "everything" holds.
      return mask.isSuperset(of: allowed)
    }
    return !mask.intersection(allowed).isEmpty
  }

  private func unsupportedReason(_ lock: OrientationLock) -> String {
    if isResizablePad {
      return "This iPad app can multitask, so iPadOS ignores orientation locks. Set UIRequiresFullScreen to lock \"\(lock)\"."
    }
    return "The app's Info.plist doesn't allow \"\(lock)\" on this device (UISupportedInterfaceOrientations)."
  }

  private var isResizablePad: Bool {
    UIDevice.current.userInterfaceIdiom == .pad
      && (Bundle.main.object(forInfoDictionaryKey: "UIRequiresFullScreen") as? Bool) != true
  }

  // MARK: - Reading and reporting (main queue only)

  private func state() -> OrientationState {
    OrientationState(orientation: currentOrientation(), lock: ScreenOrientationDelegate.lock)
  }

  private func currentOrientation() -> Orientation {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let scene = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
    switch scene?.effectiveGeometry.interfaceOrientation {
    case .portrait: return .portraitup
    case .portraitUpsideDown: return .portraitdown
    case .landscapeLeft: return .landscapeleft
    case .landscapeRight: return .landscaperight
    default: return .unknown
    }
  }

  private func observe(_ scene: UIWindowScene) {
    let id = ObjectIdentifier(scene)
    guard geometryObservations[id] == nil else { return }
    geometryObservations[id] = scene.observe(\.effectiveGeometry) { [weak self] _, _ in
      self?.onMain { self?.report() }
    }
  }

  /// Sends the state to every listener when it differs from the last one sent.
  private func report() {
    let current = state()
    if let last = lastReported, last.orientation == current.orientation, last.lock == current.lock { return }
    lastReported = current
    for listener in listeners.values { listener.callAndForget(current) }
  }

  /// JS calls arrive on the main thread in nitro-ui, so this is usually direct.
  private func onMain(_ work: @escaping () -> Void) {
    if Thread.isMainThread { work() } else { DispatchQueue.main.async(execute: work) }
  }
}
