public import Foundation
public import UIKit

/// A module's hooks into the scene delegate. List the type in the module's
/// `package.json` under `nitroUI.ios.sceneDelegateSubscribers`.
/// `NitroLifecycleSceneDelegate` creates one instance at launch and calls it
/// for every scene, before NitroUI's own handling. Every method is optional.
///
/// A URL that launches the app arrives in `willConnectTo`'s
/// `connectionOptions.urlContexts`; one that arrives while it runs comes
/// through `openURLContexts`.
///
/// `supportedInterfaceOrientations(for:)` (iOS 27 and later): the first
/// non-nil answer wins; `nil` means no opinion.
@MainActor
public protocol NitroSceneDelegateSubscriber: AnyObject {
  init()

  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions)
  func sceneDidDisconnect(_ scene: UIScene)
  func sceneDidBecomeActive(_ scene: UIScene)
  func sceneWillResignActive(_ scene: UIScene)
  func sceneWillEnterForeground(_ scene: UIScene)
  func sceneDidEnterBackground(_ scene: UIScene)

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>)
  func scene(_ scene: UIScene, continue userActivity: NSUserActivity)

  func supportedInterfaceOrientations(for windowScene: UIWindowScene) -> UIInterfaceOrientationMask?
}

public extension NitroSceneDelegateSubscriber {
  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {}
  func sceneDidDisconnect(_ scene: UIScene) {}
  func sceneDidBecomeActive(_ scene: UIScene) {}
  func sceneWillResignActive(_ scene: UIScene) {}
  func sceneWillEnterForeground(_ scene: UIScene) {}
  func sceneDidEnterBackground(_ scene: UIScene) {}

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {}
  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {}

  func supportedInterfaceOrientations(for windowScene: UIWindowScene) -> UIInterfaceOrientationMask? { nil }
}
