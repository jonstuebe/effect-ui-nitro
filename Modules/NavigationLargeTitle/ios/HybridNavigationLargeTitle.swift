internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridNavigationLargeTitle: HybridNavigationLargeTitleSpec {
  func setLargeTitle(controller: any HybridViewControllerSpec, enabled: Bool) throws {
    let viewController = controller.viewController
    let mode: UINavigationItem.LargeTitleDisplayMode = enabled ? .always : .never
    if viewController.navigationItem.largeTitleDisplayMode != mode {
      viewController.navigationItem.largeTitleDisplayMode = mode
    }
    // Each screen picks its own mode, so the bar always allows large titles.
    if let bar = viewController.navigationController?.navigationBar, !bar.prefersLargeTitles {
      bar.prefersLargeTitles = true
    }
  }
}
