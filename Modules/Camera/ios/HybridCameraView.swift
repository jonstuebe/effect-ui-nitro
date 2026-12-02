internal import AVFoundation
internal import Foundation
internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

/// A camera preview that takes pictures. The camera runs while the view is
/// in a window, so it stops when its screen is covered or closed.
final class HybridCameraView: HybridCameraViewSpec {
  typealias AllowedChildrenType = Never

  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []
  private let preview = CameraPreviewView(frame: .zero)
  var view: CameraPreviewView { preview }

  private let camera = CameraSession()
  private var inWindow = false

  var facing: CameraFacing = .back {
    didSet {
      if facing != oldValue, inWindow { camera.setFacing(facing, zoom: zoom) }
    }
  }

  var flash: CameraFlashMode = .off

  var zoom: Double = 0 {
    didSet {
      if zoom != oldValue { camera.setZoom(zoom) }
    }
  }

  var onReady: (any Callback<(), Void>)?
  var onError: (any Callback<(CameraMountError), Void>)?

  override init() throws {
    try super.init()
    preview.previewLayer.session = camera.session
    camera.onReady = { [weak self] in self?.onReady?() }
    camera.onError = { [weak self] error in self?.onError?(error) }
    preview.onWindowChange = { [weak self] inWindow in
      guard let self, inWindow != self.inWindow else { return }
      self.inWindow = inWindow
      if inWindow {
        self.camera.start(facing: self.facing, zoom: self.zoom)
      } else {
        self.camera.stop()
      }
    }
  }

  func takePicture(options: TakePictureOptions) throws -> any Promise<CapturedPicture> {
    let promise = Promise___Camera__CapturedPicture.pending()
    camera.capture(flash: flash, quality: options.quality, orientation: preview.interfaceOrientation) { result in
      DispatchQueue.main.async {
        switch result {
        case .success(let picture): promise.resolve(result: picture)
        case .failure(let error): promise.reject(error: error)
        }
      }
    }
    return promise
  }
}
