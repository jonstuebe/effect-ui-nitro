internal import AVFoundation
internal import Foundation
internal import NitroModules
internal import Photos
internal import PhotosUI
internal import UIKit
internal import UniformTypeIdentifiers

/// The system pickers: `PHPickerViewController` for the library, which runs
/// out of process and needs no permission, and `UIImagePickerController` for
/// the camera. Like the rest of the app's UIKit code, the launch methods run
/// on the main thread, where the host calls them.
///
/// Picked files are copied into Caches/ImagePicker, the way expo-image-picker
/// does it: the picker's own files are deleted once its callback returns.
final class HybridImagePicker: HybridImagePickerSpec {
  /// The open picker's promise. One picker at a time: UIKit can't present a
  /// second over a controller that's already presenting one.
  private var pending: (any Promise<PickerResult>)?
  /// The delegate the open picker holds weakly.
  private var delegate: NSObject?

  func launchImageLibrary(options: LibraryOptions) throws -> any Promise<PickerResult> {
    let presenter = try Self.presenter(busy: pending != nil)

    // With the shared library, results carry their asset identifier, which
    // gives the original file name when the app can read the library.
    var configuration = PHPickerConfiguration(photoLibrary: .shared())
    switch options.mediaTypes {
    case .images: configuration.filter = .images
    case .videos: configuration.filter = .videos
    case .all: configuration.filter = .any(of: [.images, .videos])
    }
    configuration.selectionLimit = max(0, Int(options.selectionLimit))
    // The original file, not a transcoded copy: re-encoding is ours to do.
    configuration.preferredAssetRepresentationMode = .current

    let promise = Promise___ImagePicker__PickerResult.pending()
    let delegate = LibraryDelegate(quality: options.quality) { [weak self] result in
      self?.finish(result)
    }
    let picker = PHPickerViewController(configuration: configuration)
    picker.delegate = delegate
    start(promise, delegate)
    presenter.present(picker, animated: true)
    return promise
  }

  func launchCamera(options: CameraOptions) throws -> any Promise<PickerResult> {
    guard UIImagePickerController.isSourceTypeAvailable(.camera) else {
      throw RuntimeError("This device has no camera.")
    }
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized: break
    case .notDetermined: throw RuntimeError("Ask for the camera permission before opening the camera.")
    default: throw RuntimeError("The camera permission isn't granted.")
    }
    let presenter = try Self.presenter(busy: pending != nil)

    let promise = Promise___ImagePicker__PickerResult.pending()
    let delegate = CameraDelegate(quality: options.quality) { [weak self] result in
      self?.finish(result)
    }
    let picker = UIImagePickerController()
    picker.sourceType = .camera
    picker.mediaTypes = [UTType.image.identifier]
    picker.delegate = delegate
    start(promise, delegate)
    presenter.present(picker, animated: true)
    return promise
  }

  private func start(_ promise: any Promise<PickerResult>, _ delegate: NSObject) {
    pending = promise
    self.delegate = delegate
  }

  private func finish(_ result: Result<PickerResult, Error>) {
    guard let promise = pending else { return }
    pending = nil
    delegate = nil
    switch result {
    case .success(let value): promise.resolve(result: value)
    case .failure(let error): promise.reject(error: error)
    }
  }

  private static func presenter(busy: Bool) throws -> UIViewController {
    guard !busy else { throw RuntimeError("A picker is already open.") }
    guard let presenter = frontmostController() else {
      throw RuntimeError("There's no screen to show the picker over.")
    }
    return presenter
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

private final class LibraryDelegate: NSObject, PHPickerViewControllerDelegate {
  private let quality: Double
  private let completion: (Result<PickerResult, Error>) -> Void

  init(quality: Double, completion: @escaping (Result<PickerResult, Error>) -> Void) {
    self.quality = quality
    self.completion = completion
  }

  func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
    picker.dismiss(animated: true)
    // No selection is how PHPicker reports Cancel.
    guard !results.isEmpty else {
      completion(.success(PickerResult(canceled: true, assets: [])))
      return
    }
    let group = DispatchGroup()
    let lock = NSLock()
    var assets = [PickedAsset?](repeating: nil, count: results.count)
    var failure: Error?
    for (index, result) in results.enumerated() {
      group.enter()
      Self.load(result.itemProvider, assetIdentifier: result.assetIdentifier, quality: quality) { outcome in
        lock.lock()
        switch outcome {
        case .success(let asset): assets[index] = asset
        case .failure(let error): failure = failure ?? error
        }
        lock.unlock()
        group.leave()
      }
    }
    group.notify(queue: .main) { [completion] in
      if let failure {
        completion(.failure(failure))
      } else {
        completion(.success(PickerResult(canceled: false, assets: assets.compactMap { $0 })))
      }
    }
  }

  private static func load(
    _ provider: NSItemProvider,
    assetIdentifier: String?,
    quality: Double,
    completion: @escaping (Result<PickedAsset, Error>) -> Void
  ) {
    let isVideo = !provider.hasItemConformingToTypeIdentifier(UTType.image.identifier)
      && provider.hasItemConformingToTypeIdentifier(UTType.movie.identifier)
    let type = isVideo ? UTType.movie : UTType.image
    let name = provider.suggestedName
    // The file only exists until this callback returns, so copy it here.
    provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, error in
      guard let url else {
        completion(.failure(error ?? RuntimeError("The picked file couldn't be read.")))
        return
      }
      do {
        let originalName = originalFileName(assetIdentifier: assetIdentifier, isVideo: isVideo)
        let asset = isVideo
          ? try MediaFiles.copyVideo(from: url, originalName: originalName, suggestedName: name)
          : try MediaFiles.copyImage(from: url, originalName: originalName, suggestedName: name, quality: quality)
        completion(.success(asset))
      } catch {
        completion(.failure(error))
      }
    }
  }
}

extension LibraryDelegate {
  /// The asset's original file name (`IMG_0005.JPG`), as expo-image-picker
  /// reports it. Only read when the app already has library access: asking
  /// Photos without it would prompt, and the picker itself needs none.
  /// `suggestedName` has no extension, and the picker's file names it
  /// after its type (`IMG_0005.jpeg`), so this is the only source of the
  /// original.
  fileprivate static func originalFileName(assetIdentifier: String?, isVideo: Bool) -> String? {
    guard let assetIdentifier else { return nil }
    let status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
    guard status == .authorized || status == .limited else { return nil }
    guard let asset = PHAsset.fetchAssets(withLocalIdentifiers: [assetIdentifier], options: nil).firstObject else {
      return nil
    }
    let resources = PHAssetResource.assetResources(for: asset)
    // The unedited resource: an edit's is named FullSizeRender.
    let types: [PHAssetResourceType] = isVideo ? [.video, .fullSizeVideo] : [.photo, .fullSizePhoto]
    let resource = types.lazy.compactMap { type in resources.first { $0.type == type } }.first ?? resources.first
    return resource?.originalFilename.nilIfEmpty
  }
}

private extension String {
  var nilIfEmpty: String? { isEmpty ? nil : self }
}

private final class CameraDelegate: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
  private let quality: Double
  private let completion: (Result<PickerResult, Error>) -> Void

  init(quality: Double, completion: @escaping (Result<PickerResult, Error>) -> Void) {
    self.quality = quality
    self.completion = completion
  }

  func imagePickerController(
    _ picker: UIImagePickerController,
    didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
  ) {
    picker.dismiss(animated: true)
    guard let image = info[.originalImage] as? UIImage else {
      completion(.failure(RuntimeError("The camera returned no photo.")))
      return
    }
    // Encoding a full-size photo takes a moment: off the main thread.
    DispatchQueue.global(qos: .userInitiated).async { [quality, completion] in
      let result = Result { try MediaFiles.write(image, quality: quality, fileName: nil) }
      DispatchQueue.main.async {
        completion(result.map { PickerResult(canceled: false, assets: [$0]) })
      }
    }
  }

  func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
    picker.dismiss(animated: true)
    completion(.success(PickerResult(canceled: true, assets: [])))
  }
}
