internal import AVFoundation
internal import Foundation
internal import ImageIO
internal import NitroModules
internal import UIKit
internal import UniformTypeIdentifiers

/// Copies picked media into Caches/ImagePicker and describes it. Runs on
/// the item provider's background queues.
enum MediaFiles {
  static func copyImage(from source: URL, originalName: String?, suggestedName: String?, quality: Double) throws -> PickedAsset {
    let ext = source.pathExtension.isEmpty ? "jpg" : source.pathExtension.lowercased()
    if quality < 1 {
      guard let image = UIImage(contentsOfFile: source.path) else {
        throw RuntimeError("The picked image couldn't be decoded.")
      }
      // Re-encoded as JPEG, so the name says so.
      return try write(image, quality: quality, fileName: fileName(originalName, suggestedName, source: source, ext: "jpg"))
    }
    // Full quality: the original bytes, so nothing is lost to re-encoding.
    let destination = try newFile(extension: ext)
    try FileManager.default.copyItem(at: source, to: destination)
    let size = pixelSize(of: destination)
    return PickedAsset(
      uri: destination.absoluteString,
      width: size.width,
      height: size.height,
      type: .image,
      fileName: fileName(originalName, suggestedName, source: source, ext: ext),
      fileSize: fileSize(of: destination),
      mimeType: mimeType(of: ext),
      duration: nil
    )
  }

  static func write(_ image: UIImage, quality: Double, fileName: String?) throws -> PickedAsset {
    guard let data = image.jpegData(compressionQuality: min(max(quality, 0), 1)) else {
      throw RuntimeError("The image couldn't be encoded as JPEG.")
    }
    let destination = try newFile(extension: "jpg")
    try data.write(to: destination)
    // `size` is in points and already turned upright by the image's orientation.
    return PickedAsset(
      uri: destination.absoluteString,
      width: Double(image.size.width * image.scale),
      height: Double(image.size.height * image.scale),
      type: .image,
      fileName: fileName ?? destination.lastPathComponent,
      fileSize: Double(data.count),
      mimeType: "image/jpeg",
      duration: nil
    )
  }

  static func copyVideo(from source: URL, originalName: String?, suggestedName: String?) throws -> PickedAsset {
    let ext = source.pathExtension.isEmpty ? "mov" : source.pathExtension.lowercased()
    let destination = try newFile(extension: ext)
    try FileManager.default.copyItem(at: source, to: destination)
    let asset = AVURLAsset(url: destination)
    var width = 0.0
    var height = 0.0
    if let track = asset.tracks(withMediaType: .video).first {
      // The transform turns a portrait recording's landscape frames upright.
      let size = track.naturalSize.applying(track.preferredTransform)
      width = abs(Double(size.width))
      height = abs(Double(size.height))
    }
    let seconds = CMTimeGetSeconds(asset.duration)
    return PickedAsset(
      uri: destination.absoluteString,
      width: width,
      height: height,
      type: .video,
      fileName: fileName(originalName, suggestedName, source: source, ext: ext),
      fileSize: fileSize(of: destination),
      mimeType: mimeType(of: ext),
      duration: seconds.isFinite ? (seconds * 1000).rounded() : nil
    )
  }

  /// The name to report for a copy whose bytes have the extension `ext`:
  /// the asset's original name when its extension names the same type
  /// (`IMG_0005.JPG` for `jpeg`), else that name's stem with `ext`. Without
  /// the original, the picker's suggested name with the picker file's own
  /// extension, as it spelled it.
  private static func fileName(_ originalName: String?, _ suggestedName: String?, source: URL, ext: String) -> String? {
    if let originalName {
      let original = URL(fileURLWithPath: originalName)
      let stem = original.deletingPathExtension().lastPathComponent
      return sameType(original.pathExtension, ext) ? originalName : "\(stem).\(ext)"
    }
    guard let suggestedName else { return nil }
    let sourceExt = source.pathExtension
    return "\(suggestedName).\(sameType(sourceExt, ext) ? sourceExt : ext)"
  }

  private static func sameType(_ a: String, _ b: String) -> Bool {
    if a.caseInsensitiveCompare(b) == .orderedSame { return !a.isEmpty }
    guard let typeA = UTType(filenameExtension: a), let typeB = UTType(filenameExtension: b) else { return false }
    return typeA == typeB
  }

  private static func newFile(extension ext: String) throws -> URL {
    let caches = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    let directory = caches.appendingPathComponent("ImagePicker", isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    return directory.appendingPathComponent("\(UUID().uuidString).\(ext)")
  }

  /// Read from the file's header, without decoding it. EXIF orientations 5
  /// to 8 are rotated a quarter turn, so width and height swap.
  private static func pixelSize(of url: URL) -> (width: Double, height: Double) {
    guard
      let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let width = properties[kCGImagePropertyPixelWidth] as? Double,
      let height = properties[kCGImagePropertyPixelHeight] as? Double
    else { return (0, 0) }
    let orientation = properties[kCGImagePropertyOrientation] as? Int ?? 1
    return orientation >= 5 ? (height, width) : (width, height)
  }

  private static func fileSize(of url: URL) -> Double? {
    (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? NSNumber)?.doubleValue
  }

  private static func mimeType(of ext: String) -> String? {
    UTType(filenameExtension: ext)?.preferredMIMEType
  }
}
