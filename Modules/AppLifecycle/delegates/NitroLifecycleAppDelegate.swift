internal import NitroLifecycleHooks
public import Foundation
public import NitroUIRuntime
public import UIKit

/// The app delegate that calls every `NitroAppDelegateSubscriber`, then
/// NitroUI's own handling. The app's `AppDelegate` subclasses it; an
/// override must call `super` for the subscribers to run.
open class NitroLifecycleAppDelegate: NitroUIAppDelegate {
  private var subscribers: [any NitroAppDelegateSubscriber] { NitroLifecycleSubscribers.app }

  @objc(application:willFinishLaunchingWithOptions:)
  open func application(
    _ application: UIApplication,
    willFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    observeApplicationState()
    var result = true
    for subscriber in subscribers {
      if !subscriber.application(application, willFinishLaunchingWithOptions: launchOptions) { result = false }
    }
    return result
  }

  open override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    var result = true
    for subscriber in subscribers {
      if !subscriber.application(application, didFinishLaunchingWithOptions: launchOptions) { result = false }
    }
    let base = super.application(application, didFinishLaunchingWithOptions: launchOptions)
    return result && base
  }

  // With scenes, UIKit calls the scene delegate rather than these app delegate
  // methods, but still posts the app-wide notifications.
  private func observeApplicationState() {
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(didBecomeActive), name: UIApplication.didBecomeActiveNotification, object: nil)
    center.addObserver(self, selector: #selector(willResignActive), name: UIApplication.willResignActiveNotification, object: nil)
    center.addObserver(self, selector: #selector(didEnterBackground), name: UIApplication.didEnterBackgroundNotification, object: nil)
    center.addObserver(self, selector: #selector(willEnterForeground), name: UIApplication.willEnterForegroundNotification, object: nil)
  }

  @objc private func didBecomeActive() {
    for subscriber in subscribers { subscriber.applicationDidBecomeActive(.shared) }
  }

  @objc private func willResignActive() {
    for subscriber in subscribers { subscriber.applicationWillResignActive(.shared) }
  }

  @objc private func didEnterBackground() {
    for subscriber in subscribers { subscriber.applicationDidEnterBackground(.shared) }
  }

  @objc private func willEnterForeground() {
    for subscriber in subscribers { subscriber.applicationWillEnterForeground(.shared) }
  }

  @objc(application:openURL:options:)
  open func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
    var handled = false
    for subscriber in subscribers {
      if subscriber.application(app, open: url, options: options) { handled = true }
    }
    return handled
  }

  @objc(application:continueUserActivity:restorationHandler:)
  open func application(
    _ application: UIApplication,
    continue userActivity: NSUserActivity,
    restorationHandler: @escaping ([any UIUserActivityRestoring]?) -> Void
  ) -> Bool {
    var handled = false
    for subscriber in subscribers {
      if subscriber.application(application, continue: userActivity, restorationHandler: restorationHandler) { handled = true }
    }
    return handled
  }

  @objc(application:didRegisterForRemoteNotificationsWithDeviceToken:)
  open func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
    for subscriber in subscribers {
      subscriber.application(application, didRegisterForRemoteNotificationsWithDeviceToken: deviceToken)
    }
  }

  @objc(application:didFailToRegisterForRemoteNotificationsWithError:)
  open func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: any Error) {
    for subscriber in subscribers {
      subscriber.application(application, didFailToRegisterForRemoteNotificationsWithError: error)
    }
  }

  // Before iOS 27, UIKit asks here. Implementing it means UIKit no longer reads
  // the Info.plist itself, so with no answer this returns the Info.plist's set.
  @available(iOS, deprecated: 27.0)
  @objc(application:supportedInterfaceOrientationsForWindow:)
  open func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
    for subscriber in subscribers {
      if let mask = subscriber.application(application, supportedInterfaceOrientationsFor: window) { return mask }
    }
    return NitroLifecycleSubscribers.infoPlistOrientations
  }
}
