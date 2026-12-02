internal import AVFoundation
internal import Foundation
internal import NitroModules
internal import Photos
internal import UIKit
internal import UniformTypeIdentifiers

/// The photo library through the Photos framework, as expo-media-library's
/// iOS module does: `PHAssetChangeRequest` to save, `PHFetchResult` to list,
/// `PHImageManager` for thumbnails, and `PHContentEditingInput` /
/// `AVURLAsset` to turn a `ph://` asset into a file.
///
/// Each call checks the authorization it needs first and rejects with
/// `[PermissionDenied]`, rather than letting Photos prompt by itself:
/// JavaScript asks through the Permissions module, like everything else.
final class HybridMediaLibrary: HybridMediaLibrarySpec {
  func saveToLibrary(localUri: String) throws -> any Promise<Void> {
    let (file, type) = try Self.mediaFile(localUri)
    try Self.requireWriteAccess()
    return .async {
      try await Self.performChanges {
        _ = Self.creationRequest(file, type)
      }
    }
  }

  func createAsset(localUri: String, albumId: String?) throws -> any Promise<NativeAsset> {
    let (file, type) = try Self.mediaFile(localUri)
    // Reading the new asset back needs full (or limited) access.
    try Self.requireReadAccess()
    let album = try albumId.map(Self.album)
    return .async {
      let created = Placeholder()
      try await Self.performChanges {
        guard let placeholder = Self.creationRequest(file, type)?.placeholderForCreatedAsset else { return }
        created.identifier = placeholder.localIdentifier
        if let album {
          PHAssetCollectionChangeRequest(for: album)?.addAssets([placeholder] as NSArray)
        }
      }
      guard let id = created.identifier,
            let asset = PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject
      else { throw Self.failure("Failed", "The library didn't return the new asset.") }
      return Self.nativeAsset(asset)
    }
  }

  func getAssets(options: NativeAssetsOptions) throws -> any Promise<NativeAssetPage> {
    try Self.requireReadAccess()
    let first = Int(options.first)
    guard first > 0 else { throw Self.failure("Failed", "`first` must be at least 1.") }
    let offset = try Self.offset(options.after)
    let album = try options.albumId.map(Self.album)
    let types = options.mediaTypes.map { $0 == .photo ? PHAssetMediaType.image.rawValue : PHAssetMediaType.video.rawValue }
    return .parallel {
      let fetch = PHFetchOptions()
      fetch.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
      fetch.predicate = NSPredicate(format: "mediaType IN %@", types)
      let result = album.map { PHAsset.fetchAssets(in: $0, options: fetch) } ?? PHAsset.fetchAssets(with: fetch)
      let end = min(offset + first, result.count)
      let page = offset < end ? result.objects(at: IndexSet(integersIn: offset..<end)) : []
      return NativeAssetPage(
        assets: page.map(Self.nativeAsset),
        endCursor: String(max(end, offset)),
        hasNextPage: end < result.count,
        totalCount: Double(result.count)
      )
    }
  }

  func getAssetInfo(assetId: String) throws -> any Promise<NativeAssetInfo> {
    try Self.requireReadAccess()
    let asset = try Self.asset(assetId)
    return .async {
      let localUri = await (asset.mediaType == .video ? Self.videoFile(asset) : Self.imageFile(asset))
      return NativeAssetInfo(asset: Self.nativeAsset(asset), localUri: localUri.map(Self.plainFileUri))
    }
  }

  func loadThumbnail(assetId: String, width: Double, height: Double) throws -> any Promise<ArrayBuffer> {
    try Self.requireReadAccess()
    let asset = try Self.asset(assetId)
    guard width > 0, height > 0 else { throw Self.failure("Failed", "A thumbnail needs a width and height above 0.") }
    return .async {
      let options = PHImageRequestOptions()
      // One callback, with the final image, instead of a blurry one first.
      options.deliveryMode = .highQualityFormat
      options.resizeMode = .fast
      options.isNetworkAccessAllowed = true
      let image: UIImage = try await withCheckedThrowingContinuation { continuation in
        PHImageManager.default().requestImage(
          for: asset, targetSize: CGSize(width: width, height: height), contentMode: .aspectFit, options: options
        ) { image, info in
          if let image {
            continuation.resume(returning: image)
          } else {
            let reason = (info?[PHImageErrorKey] as? Error)?.localizedDescription ?? "the library returned none"
            continuation.resume(throwing: Self.failure("Failed", "No thumbnail: \(reason)."))
          }
        }
      }
      guard let jpeg = image.jpegData(compressionQuality: 0.85) else {
        throw Self.failure("Failed", "The thumbnail couldn't be encoded.")
      }
      return try ArrayBuffer.copy(data: jpeg)
    }
  }

  func getAlbums() throws -> any Promise<[NativeAlbum]> {
    try Self.requireReadAccess()
    return .parallel {
      let collections = PHAssetCollection.fetchAssetCollections(with: .album, subtype: .any, options: nil)
      var albums: [NativeAlbum] = []
      collections.enumerateObjects { collection, _, _ in albums.append(Self.nativeAlbum(collection)) }
      return albums
    }
  }

  func createAlbum(title: String, assetId: String?) throws -> any Promise<NativeAlbum> {
    try Self.requireReadAccess()
    guard !title.isEmpty else { throw Self.failure("Failed", "An album needs a title.") }
    let asset = try assetId.map(Self.asset)
    return .async {
      let created = Placeholder()
      try await Self.performChanges {
        let request = PHAssetCollectionChangeRequest.creationRequestForAssetCollection(withTitle: title)
        created.identifier = request.placeholderForCreatedAssetCollection.localIdentifier
        if let asset { request.addAssets([asset] as NSArray) }
      }
      guard let id = created.identifier,
            let album = PHAssetCollection.fetchAssetCollections(withLocalIdentifiers: [id], options: nil).firstObject
      else { throw Self.failure("Failed", "The library didn't return the new album.") }
      return Self.nativeAlbum(album)
    }
  }

  func addAssetsToAlbum(assetIds: [String], albumId: String) throws -> any Promise<Void> {
    try Self.requireReadAccess()
    let album = try Self.album(albumId)
    let assets = PHAsset.fetchAssets(withLocalIdentifiers: assetIds, options: nil)
    guard assets.count == Set(assetIds).count else {
      throw Self.failure("NotFound", "Some of those assets aren't in the library, or the app can't see them.")
    }
    guard album.canPerform(.addContent) else {
      throw Self.failure("Failed", "\"\(album.localizedTitle ?? albumId)\" doesn't take new assets.")
    }
    return .async {
      try await Self.performChanges {
        PHAssetCollectionChangeRequest(for: album)?.addAssets(assets)
      }
    }
  }

  // MARK: Helpers

  /// Carries an identifier out of a change block, which runs on Photos' own queue.
  private final class Placeholder: @unchecked Sendable {
    var identifier: String?
  }

  /// A rejection JavaScript can type: the message starts with its `[Code]`.
  private static func failure(_ code: String, _ message: String) -> Error {
    RuntimeError("[\(code)] \(message)")
  }

  private static func requireReadAccess() throws {
    switch PHPhotoLibrary.authorizationStatus(for: .readWrite) {
    case .authorized, .limited: return
    default: throw failure("PermissionDenied", "The app can't read the photo library: request media-library first.")
    }
  }

  /// Add-only access is enough to save; full access includes it.
  private static func requireWriteAccess() throws {
    if PHPhotoLibrary.authorizationStatus(for: .addOnly) == .authorized { return }
    switch PHPhotoLibrary.authorizationStatus(for: .readWrite) {
    case .authorized, .limited: return
    default:
      throw failure("PermissionDenied", "The app can't add to the photo library: request media-library-write-only first.")
    }
  }

  private static func performChanges(_ changes: @escaping @Sendable () -> Void) async throws {
    do {
      try await PHPhotoLibrary.shared().performChanges(changes)
    } catch {
      throw failure("Failed", "The photo library refused the change: \(error.localizedDescription)")
    }
  }

  /// A local file and whether it's a photo or a video, from its extension.
  private static func mediaFile(_ localUri: String) throws -> (URL, MediaType) {
    let url = localUri.hasPrefix("/") ? URL(fileURLWithPath: localUri) : URL(string: localUri)
    guard let url, url.isFileURL else {
      throw failure("Failed", "\(localUri) isn't a file:// URI.")
    }
    guard FileManager.default.fileExists(atPath: url.path) else {
      throw failure("NotFound", "There's no file at \(localUri).")
    }
    let type = UTType(filenameExtension: url.pathExtension)
    if type?.conforms(to: .image) == true { return (url, .photo) }
    if type?.conforms(to: .movie) == true { return (url, .video) }
    throw failure("Failed", "\(url.lastPathComponent) isn't an image or a video, judging by its extension.")
  }

  private static func creationRequest(_ file: URL, _ type: MediaType) -> PHAssetChangeRequest? {
    type == .photo
      ? PHAssetChangeRequest.creationRequestForAssetFromImage(atFileURL: file)
      : PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: file)
  }

  private static func asset(_ id: String) throws -> PHAsset {
    // Accept the `uri` too: `ph://` plus the identifier, as Expo's.
    let identifier = id.hasPrefix("ph://") ? String(id.dropFirst(5)) : id
    guard let asset = PHAsset.fetchAssets(withLocalIdentifiers: [identifier], options: nil).firstObject else {
      throw failure("NotFound", "There's no asset \(id), or the app can't see it.")
    }
    return asset
  }

  private static func album(_ id: String) throws -> PHAssetCollection {
    guard let album = PHAssetCollection.fetchAssetCollections(withLocalIdentifiers: [id], options: nil).firstObject else {
      throw failure("NotFound", "There's no album \(id).")
    }
    return album
  }

  /// Cursors are offsets into the sorted results. Simple, and the same on both
  /// platforms; a page can repeat or skip an asset if the library changes in between.
  private static func offset(_ cursor: String?) throws -> Int {
    guard let cursor else { return 0 }
    guard let offset = Int(cursor), offset >= 0 else { throw failure("Failed", "\"\(cursor)\" isn't a cursor from getAssets.") }
    return offset
  }

  private static func nativeAsset(_ asset: PHAsset) -> NativeAsset {
    // The original file's name; Photos keeps no name on the asset itself.
    let filename = PHAssetResource.assetResources(for: asset).first?.originalFilename ?? ""
    return NativeAsset(
      id: asset.localIdentifier,
      filename: filename,
      uri: "ph://\(asset.localIdentifier)",
      mediaType: asset.mediaType == .video ? .video : .photo,
      width: Double(asset.pixelWidth),
      height: Double(asset.pixelHeight),
      creationTime: (asset.creationDate?.timeIntervalSince1970 ?? 0) * 1000,
      modificationTime: (asset.modificationDate?.timeIntervalSince1970 ?? 0) * 1000,
      duration: asset.mediaType == .video ? asset.duration : 0
    )
  }

  private static func nativeAlbum(_ collection: PHAssetCollection) -> NativeAlbum {
    let fetch = PHFetchOptions()
    fetch.predicate = NSPredicate(
      format: "mediaType IN %@", [PHAssetMediaType.image.rawValue, PHAssetMediaType.video.rawValue]
    )
    return NativeAlbum(
      id: collection.localIdentifier,
      title: collection.localizedTitle ?? "",
      assetCount: Double(PHAsset.fetchAssets(in: collection, options: fetch).count)
    )
  }

  /// A `file:///` URI with no fragment or query. Photos hands some videos
  /// over with a fragment on the URL (`IMG_0010.MP4#YnBsaXN0…`), which
  /// isn't part of the file's path.
  private static func plainFileUri(_ url: URL) -> String {
    guard url.isFileURL else {
      var components = URLComponents(url: url, resolvingAgainstBaseURL: false)
      components?.fragment = nil
      components?.query = nil
      return components?.string ?? url.absoluteString
    }
    return URL(fileURLWithPath: url.path, isDirectory: false).absoluteString
  }

  /// The photo's full-size file, as Expo's `localUri`.
  private static func imageFile(_ asset: PHAsset) async -> URL? {
    let options = PHContentEditingInputRequestOptions()
    options.isNetworkAccessAllowed = true
    return await withCheckedContinuation { continuation in
      asset.requestContentEditingInput(with: options) { input, _ in
        continuation.resume(returning: input?.fullSizeImageURL)
      }
    }
  }

  /// The video's file. Slow-motion videos are compositions with no single file.
  private static func videoFile(_ asset: PHAsset) async -> URL? {
    let options = PHVideoRequestOptions()
    options.isNetworkAccessAllowed = true
    options.version = .original
    return await withCheckedContinuation { continuation in
      PHImageManager.default().requestAVAsset(forVideo: asset, options: options) { avAsset, _, _ in
        continuation.resume(returning: (avAsset as? AVURLAsset)?.url)
      }
    }
  }
}
