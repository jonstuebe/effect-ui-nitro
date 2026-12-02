internal import Foundation
internal import NitroModules

/// The app's files, through `FileManager`. Every call runs on `queue`, off
/// the JS thread; downloads go through `URLSession`.
///
/// Rejections start with a `[Code]` the JavaScript side turns into a typed
/// error. The common cases (missing file, existing destination) are checked
/// up front so their messages name the right path; `failure(_:_:)` maps
/// what's left from Foundation's errors.
final class HybridFileSystem: HybridFileSystemSpec {
  private static let queue = DispatchQueue(
    label: "effect-ui-nitro.FileSystem", qos: .userInitiated, attributes: .concurrent)

  var documentDirectory: String { Self.directory(.documentDirectory) }
  var cacheDirectory: String { Self.directory(.cachesDirectory) }

  func readText(uri: String, encoding: FileEncoding) throws -> any Promise<String> {
    Promise_swift__String.parallel(Self.queue) {
      let url = try Self.fileURL(uri)
      try Self.requireFile(url, uri)
      let data = try Self.attempt(uri) { try Data(contentsOf: url) }
      switch encoding {
      case .utf8:
        guard let text = String(data: data, encoding: .utf8) else {
          throw Self.error("Failed", "\(uri) isn't UTF-8 text. Read it as base64.")
        }
        return text
      case .base64:
        return data.base64EncodedString()
      }
    }
  }

  func writeText(uri: String, contents: String, encoding: FileEncoding, append: Bool) throws -> any Promise<Void> {
    Promise_void.parallel(Self.queue) {
      let url = try Self.fileURL(uri)
      try Self.requireParent(url)
      if Self.isDirectory(url) { throw Self.error("Failed", "\(uri) is a directory.") }
      let data: Data
      switch encoding {
      case .utf8:
        data = Data(contents.utf8)
      case .base64:
        guard let decoded = Data(base64Encoded: contents, options: .ignoreUnknownCharacters) else {
          throw Self.error("Failed", "The contents aren't valid base64.")
        }
        data = decoded
      }
      try Self.attempt(uri) {
        if append, FileManager.default.fileExists(atPath: url.path) {
          let handle = try FileHandle(forWritingTo: url)
          defer { try? handle.close() }
          try handle.seekToEnd()
          try handle.write(contentsOf: data)
        } else {
          try data.write(to: url, options: .atomic)
        }
      }
    }
  }

  func info(uri: String) throws -> any Promise<FileInfo> {
    Promise___FileSystem__FileInfo.parallel(Self.queue) {
      let url = try Self.fileURL(uri)
      var isDirectory: ObjCBool = false
      guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory) else {
        return FileInfo(uri: uri, exists: false, isDirectory: false, size: nil, modificationTime: nil)
      }
      let attributes = try Self.attempt(uri) { try FileManager.default.attributesOfItem(atPath: url.path) }
      let size = (attributes[.size] as? NSNumber)?.doubleValue
      let modified = (attributes[.modificationDate] as? Date).map { ($0.timeIntervalSince1970 * 1000).rounded() }
      return FileInfo(
        uri: uri, exists: true, isDirectory: isDirectory.boolValue, size: size, modificationTime: modified)
    }
  }

  func remove(uri: String, idempotent: Bool) throws -> any Promise<Void> {
    Promise_void.parallel(Self.queue) {
      let url = try Self.fileURL(uri)
      guard FileManager.default.fileExists(atPath: url.path) else {
        if idempotent { return }
        throw Self.error("NotFound", "There's nothing at \(uri).")
      }
      try Self.attempt(uri) { try FileManager.default.removeItem(at: url) }
    }
  }

  func makeDirectory(uri: String, intermediates: Bool) throws -> any Promise<Void> {
    Promise_void.parallel(Self.queue) {
      let url = try Self.fileURL(uri)
      var isDirectory: ObjCBool = false
      if FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory) {
        // Like `mkdir -p`: with intermediates, an existing directory is fine.
        if intermediates && isDirectory.boolValue { return }
        throw Self.error("AlreadyExists", "\(uri) already exists.")
      }
      if !intermediates { try Self.requireParent(url) }
      try Self.attempt(uri) {
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: intermediates)
      }
    }
  }

  func list(uri: String) throws -> any Promise<[String]> {
    Promise_swift__Array_swift__String_.parallel(Self.queue) {
      let url = try Self.fileURL(uri)
      var isDirectory: ObjCBool = false
      guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory) else {
        throw Self.error("NotFound", "There's no directory at \(uri).")
      }
      guard isDirectory.boolValue else { throw Self.error("Failed", "\(uri) isn't a directory.") }
      return try Self.attempt(uri) { try FileManager.default.contentsOfDirectory(atPath: url.path) }.sorted()
    }
  }

  func copy(from: String, to: String, overwrite: Bool) throws -> any Promise<Void> {
    Promise_void.parallel(Self.queue) {
      let (source, destination) = try Self.relocation(from, to, overwrite)
      try Self.attempt(to) { try FileManager.default.copyItem(at: source, to: destination) }
    }
  }

  func move(from: String, to: String, overwrite: Bool) throws -> any Promise<Void> {
    Promise_void.parallel(Self.queue) {
      let (source, destination) = try Self.relocation(from, to, overwrite)
      try Self.attempt(to) { try FileManager.default.moveItem(at: source, to: destination) }
    }
  }

  func download(url: String, to: String, options: DownloadOptions) throws -> any Promise<DownloadResult> {
    Promise___FileSystem__DownloadResult.async {
      guard let source = URL(string: url), ["http", "https"].contains(source.scheme?.lowercased()) else {
        throw Self.error("Failed", "\"\(url)\" isn't an http or https URL.")
      }
      let destination = try Self.fileURL(to)
      try Self.requireParent(destination)
      let overwrite = options.overwrite ?? false
      // Checked before downloading, so a refused download costs nothing.
      try Self.requireVacant(destination, to, overwrite)

      var request = URLRequest(url: source)
      for (name, value) in options.headers ?? [:] { request.setValue(value, forHTTPHeaderField: name) }
      let temporary: URL
      let response: URLResponse
      do {
        (temporary, response) = try await URLSession.shared.download(for: request)
      } catch {
        throw Self.error("Network", error.localizedDescription)
      }
      // The async API leaves the temporary file to us.
      defer { try? FileManager.default.removeItem(at: temporary) }
      let status = (response as? HTTPURLResponse)?.statusCode ?? 200
      guard (200..<300).contains(status) else {
        let reason = HTTPURLResponse.localizedString(forStatusCode: status)
        throw Self.error("Network \(status)", "The server answered \(status) (\(reason)).")
      }
      try Self.requireVacant(destination, to, overwrite)
      try Self.attempt(to) { try FileManager.default.moveItem(at: temporary, to: destination) }
      let size = try? FileManager.default.attributesOfItem(atPath: destination.path)[.size] as? NSNumber
      return DownloadResult(
        uri: to, status: Double(status), size: size?.doubleValue ?? 0, mimeType: response.mimeType)
    }
  }

  // MARK: - Helpers

  private static func directory(_ directory: FileManager.SearchPathDirectory) -> String {
    let path = FileManager.default.urls(for: directory, in: .userDomainMask)[0].absoluteString
    return path.hasSuffix("/") ? path : path + "/"
  }

  private static func error(_ code: String, _ message: String) -> RuntimeError {
    RuntimeError("[\(code)] \(message)")
  }

  private static func fileURL(_ uri: String) throws -> URL {
    guard let url = URL(string: uri), url.isFileURL, !url.path.isEmpty else {
      throw error("Failed", "\"\(uri)\" isn't a file:// URI.")
    }
    return url
  }

  private static func isDirectory(_ url: URL) -> Bool {
    var isDirectory: ObjCBool = false
    return FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory) && isDirectory.boolValue
  }

  private static func requireFile(_ url: URL, _ uri: String) throws {
    var isDirectory: ObjCBool = false
    guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory) else {
      throw error("NotFound", "There's no file at \(uri).")
    }
    if isDirectory.boolValue { throw error("Failed", "\(uri) is a directory.") }
  }

  private static func requireParent(_ url: URL) throws {
    let parent = url.deletingLastPathComponent()
    guard isDirectory(parent) else {
      throw error("NotFound", "The directory \(parent.absoluteString) doesn't exist.")
    }
  }

  private static func requireVacant(_ url: URL, _ uri: String, _ overwrite: Bool) throws {
    guard FileManager.default.fileExists(atPath: url.path) else { return }
    guard overwrite else { throw error("AlreadyExists", "\(uri) already exists.") }
    try attempt(uri) { try FileManager.default.removeItem(at: url) }
  }

  /// Checks a copy or move, and clears an existing destination when overwriting.
  private static func relocation(_ from: String, _ to: String, _ overwrite: Bool) throws -> (URL, URL) {
    let source = try fileURL(from)
    let destination = try fileURL(to)
    guard FileManager.default.fileExists(atPath: source.path) else {
      throw error("NotFound", "There's nothing at \(from).")
    }
    try requireParent(destination)
    // Overwriting deletes the destination first, which would delete the
    // source too when it's the same path or inside it.
    let sourcePath = source.resolvingSymlinksInPath().standardizedFileURL.pathComponents
    let destinationPath = destination.resolvingSymlinksInPath().standardizedFileURL.pathComponents
    if sourcePath.starts(with: destinationPath) || destinationPath.starts(with: sourcePath) {
      throw error("Failed", "Can't copy or move \(from) onto or into itself.")
    }
    try requireVacant(destination, to, overwrite)
    return (source, destination)
  }

  /// Runs a Foundation call, giving its error a code.
  @discardableResult
  private static func attempt<T>(_ uri: String, _ run: () throws -> T) throws -> T {
    do {
      return try run()
    } catch let error as RuntimeError {
      throw error
    } catch {
      throw failure(error, uri)
    }
  }

  private static func failure(_ underlying: Error, _ uri: String) -> RuntimeError {
    let nsError = underlying as NSError
    let posix = (nsError.userInfo[NSUnderlyingErrorKey] as? NSError).flatMap {
      $0.domain == NSPOSIXErrorDomain ? Int32($0.code) : nil
    } ?? (nsError.domain == NSPOSIXErrorDomain ? Int32(nsError.code) : nil)
    let cocoa = nsError.domain == NSCocoaErrorDomain ? CocoaError.Code(rawValue: nsError.code) : nil

    switch (cocoa, posix) {
    case (.fileNoSuchFile?, _), (.fileReadNoSuchFile?, _), (_, ENOENT?):
      return error("NotFound", "There's nothing at \(uri).")
    case (.fileWriteFileExists?, _), (_, EEXIST?):
      return error("AlreadyExists", "\(uri) already exists.")
    case (.fileReadNoPermission?, _), (.fileWriteNoPermission?, _), (.fileWriteVolumeReadOnly?, _),
      (_, EACCES?), (_, EPERM?), (_, EROFS?):
      return error("PermissionDenied", "The app isn't allowed to access \(uri).")
    default:
      return error("Failed", nsError.localizedDescription)
    }
  }
}
