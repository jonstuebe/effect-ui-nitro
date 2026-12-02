import NitroUIApp
import NitroUIDev
import NitroUIRuntime
import Notifications
import ScreenOrientation
import UIKit

@main
final class AppDelegate: NitroUIAppDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    nitroUIRegisterAppModules()
    // Before launch ends, so a tap on a notification that launched the app reaches the Notifications module.
    NotificationsDelegate.install()
    registerDevLoader()
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  // Before iOS 27, UIKit asks here which orientations ScreenOrientation's lock allows.
  @available(iOS, deprecated: 27.0)
  @objc(application:supportedInterfaceOrientationsForWindow:)
  func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
    ScreenOrientationDelegate.supportedInterfaceOrientations
  }
}
