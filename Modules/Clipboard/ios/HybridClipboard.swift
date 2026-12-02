internal import Foundation
internal import NitroModules
internal import UIKit

/// The general pasteboard, `UIPasteboard.general`. A port of expo-clipboard's
/// iOS module, trimmed to plain text, URLs and reading images.
///
/// The `has*` checks read the pasteboard's type information only, so they
/// don't show the "pasted from" banner (iOS 16+); the `get*` reads do.
final class HybridClipboard: HybridClipboardSpec {
  /// Pasteboard reads and writes run here, off the JS thread: a read can wait
  /// on the app that copied the content, and encoding an image takes a while.
  private static let queue = DispatchQueue(label: "app.clipboard")

  private let lock = NSLock()
  private var listeners: [UUID: any Callback<ClipboardChange, Void>] = [:]
  private var observers: [any NSObjectProtocol] = []
  /// The `changeCount` last reported, so one change is reported once.
  private var reportedChangeCount = UIPasteboard.general.changeCount

  override init() throws {
    try super.init()
    let center = NotificationCenter.default
    // Only changes made while this app is in the foreground post the
    // notification. Other apps' changes show up as a new `changeCount` when
    // this app becomes active again.
    observers = [UIPasteboard.changedNotification, UIApplication.didBecomeActiveNotification].map { name in
      center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in self?.reportChange() }
    }
  }

  deinit {
    observers.forEach(NotificationCenter.default.removeObserver)
  }

  func getString() throws -> any Promise<String> {
    .parallel(Self.queue) { UIPasteboard.general.string ?? "" }
  }

  func setString(text: String) throws -> any Promise<Void> {
    .parallel(Self.queue) { UIPasteboard.general.string = text }
  }

  func hasString() throws -> any Promise<Bool> {
    .parallel(Self.queue) { UIPasteboard.general.hasStrings }
  }

  func getUrl() throws -> any Promise<String?> {
    .parallel(Self.queue) { UIPasteboard.general.url?.absoluteString }
  }

  func setUrl(url: String) throws -> any Promise<Void> {
    guard let parsed = URL(string: url), parsed.scheme != nil else {
      throw RuntimeError("\"\(url)\" isn't a valid URL.")
    }
    return .parallel(Self.queue) { UIPasteboard.general.url = parsed }
  }

  func hasUrl() throws -> any Promise<Bool> {
    .parallel(Self.queue) { UIPasteboard.general.hasURLs }
  }

  func getImage() throws -> any Promise<ClipboardImage?> {
    .parallel(Self.queue) {
      guard let image = UIPasteboard.general.image else { return nil }
      guard let png = image.pngData() else { throw RuntimeError("The clipboard's image couldn't be read as PNG.") }
      return ClipboardImage(
        data: "data:image/png;base64,\(png.base64EncodedString())",
        width: image.size.width,
        height: image.size.height
      )
    }
  }

  func hasImage() throws -> any Promise<Bool> {
    .parallel(Self.queue) { UIPasteboard.general.hasImages }
  }

  func addChangeListener(listener: any Callback<ClipboardChange, Void>) throws -> ListenerSubscription {
    let id = UUID()
    lock.withLock { listeners[id] = listener }
    return ListenerSubscription(remove: .native { [weak self] in
      guard let self else { return }
      _ = self.lock.withLock { self.listeners.removeValue(forKey: id) }
    })
  }

  /// Runs on the main queue. UIKit posts `changedNotification` more than once
  /// for some changes, so it reports only a `changeCount` it hasn't yet.
  private func reportChange() {
    let pasteboard = UIPasteboard.general
    let changeCount = pasteboard.changeCount
    guard changeCount != reportedChangeCount else { return }
    reportedChangeCount = changeCount
    var contentTypes: [ClipboardContentType] = []
    if pasteboard.hasStrings { contentTypes.append(.plainText) }
    if pasteboard.hasURLs { contentTypes.append(.url) }
    if pasteboard.hasImages { contentTypes.append(.image) }
    let change = ClipboardChange(contentTypes: contentTypes)
    // Call outside the lock: a listener may remove itself.
    let current = lock.withLock { Array(listeners.values) }
    for listener in current {
      listener.callAndForget(change)
    }
  }
}
