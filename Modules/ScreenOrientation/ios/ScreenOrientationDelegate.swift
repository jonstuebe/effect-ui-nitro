internal import Foundation
public import UIKit

/// The orientations UIKit may turn the app to, for the app's own delegates to
/// return. nitro-ui owns the view controllers, so the lock can't live in a
/// `supportedInterfaceOrientations` override; the scene and app delegates in
/// `ios/` are the hooks UIKit asks instead, and they forward here:
///
/// ```swift
/// // SceneDelegate, iOS 27 and later
/// func supportedInterfaceOrientations(for windowScene: UIWindowScene) -> UIInterfaceOrientationMask {
///   ScreenOrientationDelegate.supportedInterfaceOrientations
/// }
/// // AppDelegate, before iOS 27
/// func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
///   ScreenOrientationDelegate.supportedInterfaceOrientations
/// }
/// ```
///
/// Without a lock this is the Info.plist's set, what UIKit uses when neither hook exists.
/// Main thread only, where UIKit asks and the module locks.
public enum ScreenOrientationDelegate {
  public static var supportedInterfaceOrientations: UIInterfaceOrientationMask {
    lockMask ?? infoPlistMask
  }

  /// The locked mask, already narrowed to the Info.plist's. `nil` when unlocked.
  static var lockMask: UIInterfaceOrientationMask?
  /// The lock as it was asked for, for reading back.
  static var lock: OrientationLock = .default

  /// `UISupportedInterfaceOrientations` for this idiom: the `~ipad` or `~iphone`
  /// key that Xcode's per-device setting writes, else the plain key, else UIKit's default.
  static let infoPlistMask: UIInterfaceOrientationMask = {
    let isPad = UIDevice.current.userInterfaceIdiom == .pad
    let keys = [
      "UISupportedInterfaceOrientations~\(isPad ? "ipad" : "iphone")",
      "UISupportedInterfaceOrientations",
    ]
    for key in keys {
      guard let names = Bundle.main.object(forInfoDictionaryKey: key) as? [String] else { continue }
      let mask = names.reduce(into: UIInterfaceOrientationMask()) { mask, name in
        switch name {
        case "UIInterfaceOrientationPortrait": mask.insert(.portrait)
        case "UIInterfaceOrientationPortraitUpsideDown": mask.insert(.portraitUpsideDown)
        case "UIInterfaceOrientationLandscapeLeft": mask.insert(.landscapeLeft)
        case "UIInterfaceOrientationLandscapeRight": mask.insert(.landscapeRight)
        default: break
        }
      }
      if !mask.isEmpty { return mask }
    }
    return isPad ? .all : .allButUpsideDown
  }()

  /// Whether the app's delegates have a hook UIKit will ask. Without one a lock can't hold.
  static var isInstalled: Bool {
    let application = UIApplication.shared
    if application.delegate?.responds(to: NSSelectorFromString("application:supportedInterfaceOrientationsForWindow:")) == true {
      return true
    }
    if #available(iOS 27.0, *) {
      let selector = NSSelectorFromString("supportedInterfaceOrientationsForWindowScene:")
      return application.connectedScenes.contains { ($0.delegate as? NSObject)?.responds(to: selector) == true }
    }
    return false
  }
}
