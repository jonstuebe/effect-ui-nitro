internal import AVFoundation
internal import Foundation
internal import NitroModules
internal import UIKit

/// The capture session behind one camera view. Every session change runs on
/// its own serial queue, as Apple asks (`startRunning` blocks); events go
/// back to the main thread, where the view and JavaScript live.
final class CameraSession {
  let session = AVCaptureSession()
  private let queue = DispatchQueue(label: "app.camera.session", qos: .userInitiated)
  private let photoOutput = AVCapturePhotoOutput()

  // Owned by `queue`.
  private var input: AVCaptureDeviceInput?
  private var outputAdded = false
  private var wanted = false
  private var captures: [PhotoCapture] = []
  private var runtimeErrorObserver: (any NSObjectProtocol)?

  /// Main thread.
  var onReady: (() -> Void)?
  var onError: ((CameraMountError) -> Void)?

  init() {
    session.sessionPreset = .photo
    runtimeErrorObserver = NotificationCenter.default.addObserver(
      forName: AVCaptureSession.runtimeErrorNotification, object: session, queue: .main
    ) { [weak self] notification in
      let error = notification.userInfo?[AVCaptureSessionErrorKey] as? NSError
      self?.onError?(CameraMountError(
        code: .configuration,
        message: "The camera stopped: \(error?.localizedDescription ?? "unknown error")."
      ))
    }
  }

  deinit {
    if let runtimeErrorObserver { NotificationCenter.default.removeObserver(runtimeErrorObserver) }
    let session = session
    queue.async { session.stopRunning() }
  }

  /// Starts the camera facing `facing`, or reports why it can't.
  func start(facing: CameraFacing, zoom: Double) {
    queue.async { [weak self] in
      guard let self else { return }
      self.wanted = true
      self.configureAndRun(facing: facing, zoom: zoom)
    }
  }

  func stop() {
    queue.async { [weak self] in
      guard let self else { return }
      self.wanted = false
      if self.session.isRunning { self.session.stopRunning() }
    }
  }

  /// Switches cameras. A running camera restarts on the new one and is ready again after.
  func setFacing(_ facing: CameraFacing, zoom: Double) {
    queue.async { [weak self] in
      guard let self, self.wanted else { return }
      self.configureAndRun(facing: facing, zoom: zoom)
    }
  }

  func setZoom(_ zoom: Double) {
    queue.async { [weak self] in
      guard let device = self?.input?.device else { return }
      Self.apply(zoom: zoom, to: device)
    }
  }

  func capture(
    flash: CameraFlashMode,
    quality: Double,
    orientation: UIInterfaceOrientation,
    completion: @escaping (Result<CapturedPicture, any Error>) -> Void
  ) {
    queue.async { [weak self] in
      guard let self else { return }
      guard self.session.isRunning, let connection = self.photoOutput.connection(with: .video) else {
        return completion(.failure(RuntimeError("The camera isn't running.")))
      }
      CaptureRotation.apply(orientation, to: connection)
      let settings = AVCapturePhotoSettings(format: [
        AVVideoCodecKey: AVVideoCodecType.jpeg,
        AVVideoCompressionPropertiesKey: [AVVideoQualityKey: min(max(quality, 0), 1)],
      ])
      let flashMode = Self.flashMode(flash)
      // A camera without a flash (most front cameras) takes the picture without one.
      if self.photoOutput.supportedFlashModes.contains(flashMode) { settings.flashMode = flashMode }
      let capture = PhotoCapture(completion: completion) { [weak self] done in
        self?.queue.async { self?.captures.removeAll { $0 === done } }
      }
      self.captures.append(capture)
      self.photoOutput.capturePhoto(with: settings, delegate: capture)
    }
  }

  // MARK: Queue only

  private func configureAndRun(facing: CameraFacing, zoom: Double) {
    guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else {
      return fail(.permission, "The app isn't allowed to use the camera. Request the camera permission first.")
    }
    let position: AVCaptureDevice.Position = facing == .front ? .front : .back
    guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: position) else {
      #if targetEnvironment(simulator)
      return fail(.unavailable, "The iOS simulator has no camera.")
      #else
      return fail(.unavailable, "This device has no \(facing == .front ? "front" : "back") camera.")
      #endif
    }

    if input?.device != device {
      let next: AVCaptureDeviceInput
      do {
        next = try AVCaptureDeviceInput(device: device)
      } catch {
        return fail(.configuration, "The camera couldn't open: \(error.localizedDescription)")
      }
      session.beginConfiguration()
      if let input { session.removeInput(input) }
      guard session.canAddInput(next) else {
        if let input { session.addInput(input) }
        session.commitConfiguration()
        return fail(.configuration, "The camera couldn't be added to the capture session.")
      }
      session.addInput(next)
      input = next
      if !outputAdded {
        guard session.canAddOutput(photoOutput) else {
          session.commitConfiguration()
          return fail(.configuration, "The camera can't take pictures in this session.")
        }
        session.addOutput(photoOutput)
        outputAdded = true
      }
      session.commitConfiguration()
    }
    Self.apply(zoom: zoom, to: device)

    if !session.isRunning { session.startRunning() }
    // `startRunning` returns once frames flow, or failed with a runtime error notification.
    guard session.isRunning else { return }
    DispatchQueue.main.async { [weak self] in self?.onReady?() }
  }

  private func fail(_ code: CameraMountErrorCode, _ message: String) {
    DispatchQueue.main.async { [weak self] in
      self?.onError?(CameraMountError(code: code, message: message))
    }
  }

  /// `zoom` 0 to 1 spans from no zoom to the device's maximum, capped at
  /// 10x: past that a wide camera's digital zoom is only blur.
  private static func apply(zoom: Double, to device: AVCaptureDevice) {
    let maxFactor = min(device.maxAvailableVideoZoomFactor, 10)
    let minFactor = device.minAvailableVideoZoomFactor
    let factor = minFactor + CGFloat(min(max(zoom, 0), 1)) * (maxFactor - minFactor)
    do {
      try device.lockForConfiguration()
      device.videoZoomFactor = factor
      device.unlockForConfiguration()
    } catch {
      // Another app holds the configuration lock; the zoom stays as it was.
    }
  }

  private static func flashMode(_ flash: CameraFlashMode) -> AVCaptureDevice.FlashMode {
    switch flash {
    case .off: return .off
    case .on: return .on
    case .auto: return .auto
    }
  }
}
