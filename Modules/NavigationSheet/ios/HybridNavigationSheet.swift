internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

/// The sheet options nitro-ui-navigation's screen doesn't have, for one
/// modal screen. nitro-ui-navigation presents each modal screen in its own
/// UINavigationController and sets the sheet's fraction detents, grabber and
/// corners; this follows that sheet and sets the rest on it.
final class HybridNavigationSheet: HybridNavigationSheetSpec {
  private weak var controller: UIViewController?
  private var presence: SheetPresenceView?
  private var configuration: SheetConfiguration?
  private let delegate = SheetDelegate()

  func attach(controller: any HybridViewControllerSpec) throws {
    try detach()
    let viewController = controller.viewController
    self.controller = viewController
    // The stack presents the sheet when it gets the screen, or later when an
    // earlier sheet has finished closing; the screen's view entering a window
    // is the one signal both share.
    let presence = SheetPresenceView()
    presence.onWindow = { [weak self] in self?.apply() }
    viewController.view.addSubview(presence)
    self.presence = presence
  }

  func configure(configuration: SheetConfiguration) throws {
    let detents = configuration.detents
    if detents.isEmpty { throw RuntimeError("A sheet needs at least one detent.") }
    for detent in detents {
      if detent.value <= 0 { throw RuntimeError("Sheet detents must be above 0.") }
      if detent.kind == .fraction && detent.value > 1 { throw RuntimeError("A fraction detent can be at most 1.") }
    }
    if let index = configuration.selectedDetentIndex, detents.indices.contains(Int(index)) == false {
      throw RuntimeError("Detent index \(Int(index)) is out of range for \(detents.count) detents.")
    }
    self.configuration = configuration
    apply()
  }

  func detach() throws {
    presence?.removeFromSuperview()
    presence = nil
    // Through the superclass: nitro-ui-navigation's delegate isn't a sheet delegate.
    if let presentation: UIPresentationController = sheet(), presentation.delegate === delegate {
      presentation.delegate = delegate.forward
    }
    controller = nil
  }

  func setOnDetentChange(listener: (any Callback<Double, Void>)?) throws {
    guard let listener else {
      delegate.onDetentChange = nil
      return
    }
    delegate.onDetentChange = { index in Self.call { try listener.callSync(Double(index)) } }
  }

  func setOnDismissAttempt(listener: (any Callback<(), Void>)?) throws {
    guard let listener else {
      delegate.onDismissAttempt = nil
      return
    }
    delegate.onDismissAttempt = { Self.call { try listener.callSync() } }
  }

  private static func call(_ body: () throws -> Void) {
    do { try body() } catch { UIErrorHandler.report(error) }
  }

  /// The sheet presenting the screen, while it's presented as one.
  private func sheet() -> UISheetPresentationController? {
    guard let controller, let container = controller.navigationController,
          container.viewControllers.first === controller, container.presentingViewController != nil else { return nil }
    return container.sheetPresentationController
  }

  private func apply() {
    guard let configuration, let sheet = sheet() else { return }
    // nitro-ui-navigation's delegate hears swipe-down dismissals, so it keeps
    // hearing them through this one.
    let presentation: UIPresentationController = sheet
    if presentation.delegate !== delegate {
      delegate.forward = presentation.delegate
      presentation.delegate = delegate
    }
    sheet.presentedViewController.isModalInPresentation = !configuration.dismissible
    let count = configuration.detents.count
    let undimmed = Int(configuration.largestUndimmedDetentIndex)
    sheet.animateChanges {
      // Same identifiers as nitro-ui-navigation's, so the detent it opened at stays selected.
      sheet.detents = configuration.detents.enumerated().map { index, detent -> UISheetPresentationController.Detent in
        let value = CGFloat(detent.value)
        let kind = detent.kind
        return .custom(identifier: Self.identifier(index)) { context -> CGFloat? in
          switch kind {
          case .fraction: return context.maximumDetentValue * value
          // UIKit's detent heights leave out the bottom safe area, as does the screen's content.
          case .height, .content: return min(value, context.maximumDetentValue)
          }
        }
      }
      sheet.invalidateDetents()
      sheet.largestUndimmedDetentIdentifier = undimmed >= 0 ? Self.identifier(min(undimmed, count - 1)) : nil
      sheet.prefersScrollingExpandsWhenScrolledToEdge = configuration.expandsWhenScrolledToEdge
      sheet.prefersEdgeAttachedInCompactHeight = configuration.edgeAttachedInCompactHeight
      if let index = configuration.selectedDetentIndex {
        let identifier = Self.identifier(Int(index))
        if sheet.selectedDetentIdentifier != identifier { sheet.selectedDetentIdentifier = identifier }
      }
    }
  }

  private static func identifier(_ index: Int) -> UISheetPresentationController.Detent.Identifier {
    return UISheetPresentationController.Detent.Identifier("\(index)")
  }
}

/// Tells its owner when the screen it's in enters a window.
private final class SheetPresenceView: UIView {
  var onWindow: (() -> Void)?

  init() {
    super.init(frame: .zero)
    isHidden = true
    isUserInteractionEnabled = false
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil { onWindow?() }
  }
}

/// Reports drags between detents and blocked dismissals, and passes the
/// dismissal calls on to the delegate it replaced.
private final class SheetDelegate: NSObject, UISheetPresentationControllerDelegate {
  weak var forward: (any UIAdaptivePresentationControllerDelegate)?
  var onDetentChange: ((Int) -> Void)?
  var onDismissAttempt: (() -> Void)?

  // UIKit only calls this for the person's drags, not when code sets the detent.
  func sheetPresentationControllerDidChangeSelectedDetentIdentifier(_ sheet: UISheetPresentationController) {
    guard let raw = sheet.selectedDetentIdentifier?.rawValue, let index = Int(raw) else { return }
    onDetentChange?(index)
  }

  func presentationControllerDidAttemptToDismiss(_ presentationController: UIPresentationController) {
    onDismissAttempt?()
    forward?.presentationControllerDidAttemptToDismiss?(presentationController)
  }

  func presentationControllerShouldDismiss(_ presentationController: UIPresentationController) -> Bool {
    return forward?.presentationControllerShouldDismiss?(presentationController) ?? true
  }

  func presentationControllerWillDismiss(_ presentationController: UIPresentationController) {
    forward?.presentationControllerWillDismiss?(presentationController)
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    forward?.presentationControllerDidDismiss?(presentationController)
  }
}
