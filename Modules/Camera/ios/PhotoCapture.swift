internal import AVFoundation
internal import Foundation
internal import ImageIO
internal import NitroModules

/// One picture in flight: writes the JPEG to the cache directory and
/// reports where, with its upright size. `AVCapturePhotoOutput` holds its
/// delegate weakly, so `CameraSession` keeps this until `onFinish`.
final class PhotoCapture: NSObject, AVCapturePhotoCaptureDelegate {
  private let completion: (Result<CapturedPicture, any Error>) -> Void
  private let onFinish: (PhotoCapture) -> Void
  private var result: Result<CapturedPicture, any Error>?

  init(completion: @escaping (Result<CapturedPicture, any Error>) -> Void, onFinish: @escaping (PhotoCapture) -> Void) {
    self.completion = completion
    self.onFinish = onFinish
  }

  func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: (any Error)?) {
    if let error {
      result = .failure(RuntimeError("The camera couldn't take the picture: \(error.localizedDescription)"))
      return
    }
    guard let data = photo.fileDataRepresentation() else {
      result = .failure(RuntimeError("The camera returned no image data."))
      return
    }
    result = Result { try Self.write(data) }
  }

  func photoOutput(_ output: AVCapturePhotoOutput, didFinishCaptureFor resolvedSettings: AVCaptureResolvedPhotoSettings, error: (any Error)?) {
    let outcome = result ?? .failure(RuntimeError("The camera couldn't take the picture: \(error?.localizedDescription ?? "no photo")."))
    completion(outcome)
    onFinish(self)
  }

  private static func write(_ data: Data) throws -> CapturedPicture {
    let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("Camera", isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let file = directory.appendingPathComponent("\(UUID().uuidString).jpg")
    try data.write(to: file)
    let (width, height) = uprightSize(of: data)
    return CapturedPicture(uri: file.absoluteString, width: width, height: height)
  }

  /// The pixels stay as the sensor saw them, with an EXIF orientation to
  /// turn them upright; orientations 5 to 8 are a quarter turn.
  private static func uprightSize(of data: Data) -> (Double, Double) {
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
          let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
          let width = properties[kCGImagePropertyPixelWidth] as? Double,
          let height = properties[kCGImagePropertyPixelHeight] as? Double
    else { return (0, 0) }
    let orientation = properties[kCGImagePropertyOrientation] as? Int ?? 1
    return orientation >= 5 ? (height, width) : (width, height)
  }
}
