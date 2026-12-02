internal import Foundation
internal import NitroModules
internal import UIKit

/// The system share sheet, `UIActivityViewController`. Like the rest of the
/// app's UIKit code, `share` runs on the main thread, where the host calls it.
final class HybridShareSheet: HybridShareSheetSpec {
  /// The open sheet's promise. One sheet at a time: UIKit can't present a
  /// second over a controller that's already presenting one.
  private var pending: (any Promise<ShareResult>)?

  func share(content: ShareContent) throws -> any Promise<ShareResult> {
    var items: [Any] = []
    if let text = content.text, !text.isEmpty { items.append(text) }
    if let link = content.url, !link.isEmpty {
      guard let url = URL(string: link) else { throw RuntimeError("\"\(link)\" isn't a valid URL.") }
      items.append(url)
    }
    guard !items.isEmpty else { throw RuntimeError("Give the share sheet some text or a URL to share.") }
    guard pending == nil else { throw RuntimeError("A share sheet is already open.") }
    guard let presenter = Self.frontmostController() else {
      throw RuntimeError("There's no screen to show the share sheet over.")
    }

    let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
    if let subject = content.subject { sheet.setValue(subject, forKey: "subject") }
    // On iPad the sheet is a popover and needs an anchor, or UIKit throws.
    // Centre it at the bottom of the presenting screen, with no arrow.
    if let popover = sheet.popoverPresentationController {
      let view = presenter.view!
      popover.sourceView = view
      popover.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.maxY, width: 0, height: 0)
      popover.permittedArrowDirections = []
    }

    let promise = Promise___ShareSheet__ShareResult.pending()
    pending = promise
    sheet.completionWithItemsHandler = { [weak self] activityType, completed, _, error in
      guard let self, let promise = self.pending else { return }
      self.pending = nil
      if let error {
        // Nitro reads an error's message with `String(describing:)`, which for
        // an NSError is its debug dump; RuntimeError carries the readable one.
        promise.reject(error: RuntimeError(error.localizedDescription))
      } else {
        promise.resolve(result: ShareResult(completed: completed, target: completed ? activityType?.rawValue : nil))
      }
    }
    presenter.present(sheet, animated: true)
    return promise
  }

  /// The controller on top: the key window's root, then whatever it presents
  /// (a modal sheet from the stack navigator, say), skipping any on its way out.
  private static func frontmostController() -> UIViewController? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let window = scenes.first(where: { $0.activationState == .foregroundActive })?.keyWindow
      ?? scenes.lazy.compactMap(\.keyWindow).first
    var controller = window?.rootViewController
    while let presented = controller?.presentedViewController, !presented.isBeingDismissed {
      controller = presented
    }
    return controller
  }
}
