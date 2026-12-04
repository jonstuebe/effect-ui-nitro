public import NitroLifecycleHooks
public import UIKit

/// Installs the notification center delegate before launch ends, so a tap on
/// a notification that launched the app reaches this module. Declared in
/// package.json under `nitroUI.ios.appDelegateSubscribers`.
public final class NotificationsAppDelegateSubscriber: NitroAppDelegateSubscriber {
  public init() {}

  public func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
    NotificationsDelegate.install()
    return true
  }
}
