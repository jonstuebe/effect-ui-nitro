public import Foundation
public import UIKit

/// A module's hooks into the app delegate. List the type in the module's
/// `package.json` under `nitroUI.ios.appDelegateSubscribers`, and
/// `NitroLifecycleAppDelegate` creates one instance at launch and calls it.
/// Every method is optional; the defaults do nothing and don't change the result.
///
/// Rules for combining several subscribers, called in the generated order:
/// - `willFinishLaunching` / `didFinishLaunching`: `false` if any subscriber returns `false`.
/// - `open url` / `continue userActivity`: `true` if any subscriber returns `true`.
///   Every subscriber is called; only the one that handles the activity should call `restorationHandler`.
/// - `supportedInterfaceOrientations(for:)`: the first non-nil answer wins; `nil` means no opinion.
///
/// NitroUI apps use scenes, so UIKit doesn't call the app delegate's lifecycle
/// methods. The four app state hooks come from `UIApplication` notifications
/// instead, and fire when the app as a whole changes state. URLs and user
/// activities arrive at the scene: see `NitroSceneDelegateSubscriber`.
@MainActor
public protocol NitroAppDelegateSubscriber: AnyObject {
  init()

  func application(_ application: UIApplication, willFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool
  func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool

  func applicationDidBecomeActive(_ application: UIApplication)
  func applicationWillResignActive(_ application: UIApplication)
  func applicationDidEnterBackground(_ application: UIApplication)
  func applicationWillEnterForeground(_ application: UIApplication)

  func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any]) -> Bool
  func application(
    _ application: UIApplication,
    continue userActivity: NSUserActivity,
    restorationHandler: @escaping ([any UIUserActivityRestoring]?) -> Void
  ) -> Bool

  func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data)
  func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: any Error)

  /// Before iOS 27. From iOS 27 UIKit asks the scene instead.
  func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask?
}

public extension NitroAppDelegateSubscriber {
  func application(_ application: UIApplication, willFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool { true }
  func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool { true }

  func applicationDidBecomeActive(_ application: UIApplication) {}
  func applicationWillResignActive(_ application: UIApplication) {}
  func applicationDidEnterBackground(_ application: UIApplication) {}
  func applicationWillEnterForeground(_ application: UIApplication) {}

  func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any]) -> Bool { false }
  func application(
    _ application: UIApplication,
    continue userActivity: NSUserActivity,
    restorationHandler: @escaping ([any UIUserActivityRestoring]?) -> Void
  ) -> Bool { false }

  func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {}
  func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: any Error) {}

  func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask? { nil }
}
