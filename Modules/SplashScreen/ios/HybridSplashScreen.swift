internal import Foundation
internal import NitroModules
internal import UIKit

/// The fade nitro-ui's `Window.hideSplashScreen()` doesn't have. nitro-ui
/// overlays the launch storyboard on its window and removes it at once; like
/// expo-splash-screen's cross-dissolve, we cover the window with a snapshot of
/// what's on screen (the splash), let nitro-ui remove the real overlay under
/// it, and fade the snapshot out.
final class HybridSplashScreen: HybridSplashScreenSpec {
  var launchStoryboardName: String {
    Bundle.main.object(forInfoDictionaryKey: "UILaunchStoryboardName") as? String ?? ""
  }

  func prepareFade(duration: Double) throws -> Bool {
    guard duration.isFinite, duration >= 0 else {
      throw RuntimeError("The fade duration must be 0 or more milliseconds, not \(duration).")
    }
    // JS runs on the main thread in nitro-ui, and the snapshot must go on
    // before the overlay comes off, in this same turn.
    guard Thread.isMainThread, let window = Self.keyWindow(),
      let snapshot = window.snapshotView(afterScreenUpdates: false)
    else { return false }
    snapshot.frame = window.bounds
    snapshot.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    snapshot.isUserInteractionEnabled = false
    // Above nitro-ui's overlay, which sits at the greatest zPosition; a later sibling draws on top.
    snapshot.layer.zPosition = .greatestFiniteMagnitude
    window.addSubview(snapshot)
    // Starts after the caller has hidden the overlay underneath.
    DispatchQueue.main.async {
      UIView.animate(
        withDuration: duration / 1000, delay: 0, options: [.curveEaseOut],
        animations: { snapshot.alpha = 0 },
        completion: { _ in snapshot.removeFromSuperview() })
    }
    return true
  }

  private static func keyWindow() -> UIWindow? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let active = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
    return active?.keyWindow ?? active?.windows.first
  }
}
