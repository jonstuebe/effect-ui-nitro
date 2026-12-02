import NitroUIRuntime
import ScreenOrientation
import UIKit

final class SceneDelegate: NitroUISceneDelegate {
  // From iOS 27, UIKit asks the scene which orientations ScreenOrientation's lock allows.
  @available(iOS 27.0, *)
  @objc(supportedInterfaceOrientationsForWindowScene:)
  func supportedInterfaceOrientations(for windowScene: UIWindowScene) -> UIInterfaceOrientationMask {
    ScreenOrientationDelegate.supportedInterfaceOrientations
  }
}
