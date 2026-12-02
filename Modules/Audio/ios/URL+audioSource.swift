internal import Foundation
internal import NitroModules

extension URL {
  /// A URL a player can open: `https://`, `http://`, or a `file://` that exists.
  static func audioSource(_ uri: String) throws -> URL {
    guard let url = URL(string: uri), let scheme = url.scheme?.lowercased() else {
      throw RuntimeError("\"\(uri)\" isn't a URL. Give an https:// or file:// URI.")
    }
    switch scheme {
    case "https", "http":
      return url
    case "file":
      guard FileManager.default.fileExists(atPath: url.path) else {
        throw RuntimeError("There's no file at \(uri).")
      }
      return url
    default:
      throw RuntimeError("\(scheme): URIs can't be played. Give an https:// or file:// URI.")
    }
  }
}
