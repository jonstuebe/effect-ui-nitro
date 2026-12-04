internal import Foundation
public import UIKit

/// What `scripts/nitro-hooks.ts` generates into the app target, as an
/// Objective-C class named `NitroUILifecycleSubscriberProvider`. The module
/// finds it by name, because the module can't import the app target.
@MainActor
public protocol NitroLifecycleSubscriberProvider: AnyObject {
  static func appDelegateSubscribers() -> [any NitroAppDelegateSubscriber]
  static func sceneDelegateSubscribers() -> [any NitroSceneDelegateSubscriber]
}

/// The subscribers, created once on first use. Main thread only, like UIKit's delegates.
@MainActor
public enum NitroLifecycleSubscribers {
  public static let providerClassName = "NitroUILifecycleSubscriberProvider"

  private static var provider: (any NitroLifecycleSubscriberProvider.Type)? {
    NSClassFromString(providerClassName) as? any NitroLifecycleSubscriberProvider.Type
  }

  public static let app: [any NitroAppDelegateSubscriber] = provider?.appDelegateSubscribers() ?? []
  public static let scene: [any NitroSceneDelegateSubscriber] = provider?.sceneDelegateSubscribers() ?? []

  /// UIKit's answer when no delegate implements the orientation hooks: the
  /// Info.plist's set for this idiom, else UIKit's default.
  public static let infoPlistOrientations: UIInterfaceOrientationMask = {
    let isPad = UIDevice.current.userInterfaceIdiom == .pad
    let keys = ["UISupportedInterfaceOrientations~\(isPad ? "ipad" : "iphone")", "UISupportedInterfaceOrientations"]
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
}
