internal import AVKit
internal import UIKit

/// The video view: an `AVPlayerViewController`'s view filling it, for its
/// native controls, and word of when it enters or leaves a window, so the
/// player only exists while it can be seen. While in a window the controller
/// is a child of the nearest view controller: without a parent, UIKit shows
/// the picture but not the playback controls.
final class VideoContainerView: UIView {
  let controller = AVPlayerViewController()

  var onWindowChange: ((Bool) -> Void)?

  override init(frame: CGRect) {
    super.init(frame: frame)
    // Black behind letterboxing and before the first frame, as the platform players.
    backgroundColor = .black
    clipsToBounds = true
    controller.allowsPictureInPicturePlayback = false
    controller.entersFullScreenWhenPlaybackBegins = false
    // Lock-screen controls belong to an app-level audio policy, not one view.
    controller.updatesNowPlayingInfoCenter = false
    controller.view.backgroundColor = .clear
    addSubview(controller.view)
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil {
      attachToParentController()
    } else {
      detachFromParentController()
    }
    onWindowChange?(window != nil)
  }

  /// The nearest view controller up the responder chain: the screen this view is on.
  private var hostController: UIViewController? {
    var responder: UIResponder? = next
    while let current = responder {
      if let controller = current as? UIViewController { return controller }
      responder = current.next
    }
    return nil
  }

  private func attachToParentController() {
    guard let parent = hostController, controller.parent !== parent else { return }
    detachFromParentController()
    // Standard containment order: addChild, then add the view, then didMove.
    // Adding the view after addChild is what makes UIKit send the controller
    // its appearance callbacks, and AVKit only builds its playback controls
    // once it has appeared. With the view already in place before addChild,
    // the picture showed but the controls view was never created.
    controller.view.removeFromSuperview()
    parent.addChild(controller)
    controller.view.frame = bounds
    addSubview(controller.view)
    controller.didMove(toParent: parent)
  }

  private func detachFromParentController() {
    guard controller.parent != nil else { return }
    controller.willMove(toParent: nil)
    // removeFromParent leaves the controller's view where it is, in this view.
    controller.removeFromParent()
  }

  // The controller's view isn't a nitro-ui view, so it has no layout node: it fills this view.
  override func layoutSubviews() {
    super.layoutSubviews()
    controller.view.frame = bounds
  }
}
