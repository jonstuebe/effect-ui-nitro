public import NitroLifecycleHooks
public import UIKit

// UIKit asks the app delegate before iOS 27 and the scene from iOS 27 which
// orientations are allowed. Both answer with the lock, and with nothing when
// unlocked, so the Info.plist's set applies. Declared in package.json under `nitroUI.ios`.

public final class ScreenOrientationAppDelegateSubscriber: NitroAppDelegateSubscriber {
  public init() {}

  public func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask? {
    ScreenOrientationDelegate.lockMask
  }
}

public final class ScreenOrientationSceneDelegateSubscriber: NitroSceneDelegateSubscriber {
  public init() {}

  public func supportedInterfaceOrientations(for windowScene: UIWindowScene) -> UIInterfaceOrientationMask? {
    ScreenOrientationDelegate.lockMask
  }
}
