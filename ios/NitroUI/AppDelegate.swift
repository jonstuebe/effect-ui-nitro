import NitroUIApp
import NitroUIDev
import NitroUIRuntime
import Notifications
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
}
