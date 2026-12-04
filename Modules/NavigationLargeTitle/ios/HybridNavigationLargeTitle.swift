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
    guard enabled else { return }
    // The large title collapses and expands with the screen's scroll view.
    // UIKit's own guess only looks at the first subview chain, and only at
    // times it picks, so name it. The content may mount after this call.
    if !Self.trackScrollView(of: viewController) {
      DispatchQueue.main.async { _ = Self.trackScrollView(of: viewController) }
    }
  }

  /// Sets the shallowest scroll view in `controller`'s view as its top content scroll view.
  private static func trackScrollView(of controller: UIViewController) -> Bool {
    guard controller.isViewLoaded else { return false }
    var level: [UIView] = [controller.view]
    while !level.isEmpty {
      if let scrollView = level.first(where: { $0 is UIScrollView && !($0 is UITextView) }) as? UIScrollView {
        if controller.contentScrollView(for: .top) !== scrollView {
          controller.setContentScrollView(scrollView, for: .top)
        }
        return true
      }
      level = level.flatMap(\.subviews)
    }
    return false
  }
}
