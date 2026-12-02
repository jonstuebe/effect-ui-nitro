internal import AVFoundation
internal import UIKit

/// The preview: a view backed by an `AVCaptureVideoPreviewLayer`, which
/// tells its owner when it enters or leaves a window, so the camera only
/// runs while it can be seen.
final class CameraPreviewView: UIView {
  override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }

  var previewLayer: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }

  var onWindowChange: ((Bool) -> Void)?

  override init(frame: CGRect) {
    super.init(frame: frame)
    previewLayer.videoGravity = .resizeAspectFill
    // Black until the first frame, as the system Camera app.
    backgroundColor = .black
    clipsToBounds = true
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  /// The window's interface orientation, which pictures and the preview follow.
  var interfaceOrientation: UIInterfaceOrientation {
    window?.windowScene?.interfaceOrientation ?? .portrait
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    onWindowChange?(window != nil)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    // Rotation can change the interface orientation; keep the preview upright.
    if let connection = previewLayer.connection {
      CaptureRotation.apply(interfaceOrientation, to: connection)
    }
  }
}
