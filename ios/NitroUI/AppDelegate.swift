import NitroLifecycle
import NitroUIApp
import NitroUIDev
import UIKit

// Modules hook the app delegate through AppLifecycle's subscribers, declared in
// their package.json; see the README's "Module lifecycle hooks".
@main
final class AppDelegate: NitroLifecycleAppDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    nitroUIRegisterAppModules()
    registerDevLoader()
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }
}
