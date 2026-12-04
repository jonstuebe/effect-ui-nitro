internal import NitroLifecycleHooks
public import Foundation
public import NitroUIRuntime
public import UIKit

/// The scene delegate that calls every `NitroSceneDelegateSubscriber`, then
/// NitroUI's own handling. The app's `SceneDelegate` subclasses it.
open class NitroLifecycleSceneDelegate: NitroUISceneDelegate {
  private var subscribers: [any NitroSceneDelegateSubscriber] { NitroLifecycleSubscribers.scene }

  open override func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    for subscriber in subscribers { subscriber.scene(scene, willConnectTo: session, options: connectionOptions) }
    super.scene(scene, willConnectTo: session, options: connectionOptions)
  }

  open override func sceneDidDisconnect(_ scene: UIScene) {
    for subscriber in subscribers { subscriber.sceneDidDisconnect(scene) }
    super.sceneDidDisconnect(scene)
  }

  open override func sceneDidBecomeActive(_ scene: UIScene) {
    for subscriber in subscribers { subscriber.sceneDidBecomeActive(scene) }
    super.sceneDidBecomeActive(scene)
  }

  @objc(sceneWillResignActive:)
  open func sceneWillResignActive(_ scene: UIScene) {
    for subscriber in subscribers { subscriber.sceneWillResignActive(scene) }
  }

  @objc(sceneWillEnterForeground:)
  open func sceneWillEnterForeground(_ scene: UIScene) {
    for subscriber in subscribers { subscriber.sceneWillEnterForeground(scene) }
  }

  @objc(sceneDidEnterBackground:)
  open func sceneDidEnterBackground(_ scene: UIScene) {
    for subscriber in subscribers { subscriber.sceneDidEnterBackground(scene) }
  }

  @objc(scene:openURLContexts:)
  open func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    for subscriber in subscribers { subscriber.scene(scene, openURLContexts: URLContexts) }
  }

  @objc(scene:continueUserActivity:)
  open func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    for subscriber in subscribers { subscriber.scene(scene, continue: userActivity) }
  }

  // From iOS 27, UIKit asks the scene. With no answer, the Info.plist's set.
  @available(iOS 27.0, *)
  @objc(supportedInterfaceOrientationsForWindowScene:)
  open func supportedInterfaceOrientations(for windowScene: UIWindowScene) -> UIInterfaceOrientationMask {
    for subscriber in subscribers {
      if let mask = subscriber.supportedInterfaceOrientations(for: windowScene) { return mask }
    }
    return NitroLifecycleSubscribers.infoPlistOrientations
  }
}
