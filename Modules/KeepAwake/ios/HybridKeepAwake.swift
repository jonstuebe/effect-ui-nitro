internal import Foundation
internal import NitroModules
internal import UIKit

/// Keeps the screen awake with `UIApplication.isIdleTimerDisabled`. A port of
/// expo-keep-awake's iOS module: a set of tags, and the idle timer is off
/// while any tag is active.
///
/// The tags and the flag are only touched on the main queue, which UIKit
/// requires and which keeps them in step without a lock.
final class HybridKeepAwake: HybridKeepAwakeSpec {
  private var tags: [String] = []
  private var listeners: [UUID: any Callback<KeepAwakeState, Void>] = [:]
  private var observer: (any NSObjectProtocol)?

  override init() throws {
    try super.init()
    // Something else (another SDK, a system alert) may turn the idle timer
    // back on while the app is away; put it back as the tags say.
    observer = NotificationCenter.default.addObserver(
      forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
    ) { [weak self] _ in
      guard let self, !self.tags.isEmpty else { return }
      UIApplication.shared.isIdleTimerDisabled = true
    }
  }

  deinit {
    if let observer { NotificationCenter.default.removeObserver(observer) }
    // A JS reload drops this object with its tags; don't leave the screen on.
    if !tags.isEmpty {
      DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = false }
    }
  }

  func activate(tag: String) throws -> any Promise<Void> {
    guard !tag.isEmpty else { throw RuntimeError("Give keep-awake a tag that isn't empty.") }
    return .parallel(.main) { [self] in
      guard !tags.contains(tag) else { return }
      tags.append(tag)
      UIApplication.shared.isIdleTimerDisabled = true
      report()
    }
  }

  func deactivate(tag: String) throws -> any Promise<Void> {
    .parallel(.main) { [self] in
      guard let index = tags.firstIndex(of: tag) else {
        throw RuntimeError("The keep-awake tag \"\(tag)\" isn't active.")
      }
      tags.remove(at: index)
      if tags.isEmpty { UIApplication.shared.isIdleTimerDisabled = false }
      report()
    }
  }

  func getState() throws -> any Promise<KeepAwakeState> {
    let promise = Promise___KeepAwake__KeepAwakeState.pending()
    DispatchQueue.main.async { [self] in promise.resolve(result: state()) }
    return promise
  }

  func addChangeListener(listener: any Callback<KeepAwakeState, Void>) throws -> ListenerSubscription {
    let id = UUID()
    onMain { self.listeners[id] = listener }
    return ListenerSubscription(remove: .native { [weak self] in
      self?.onMain { _ = self?.listeners.removeValue(forKey: id) }
    })
  }

  /// Main queue only.
  private func state() -> KeepAwakeState {
    KeepAwakeState(tags: tags, activated: UIApplication.shared.isIdleTimerDisabled)
  }

  /// Main queue only.
  private func report() {
    let current = state()
    for listener in listeners.values { listener.callAndForget(current) }
  }

  /// JS calls arrive on the main thread in nitro-ui, so this is usually direct.
  private func onMain(_ work: @escaping () -> Void) {
    if Thread.isMainThread { work() } else { DispatchQueue.main.async(execute: work) }
  }
}
