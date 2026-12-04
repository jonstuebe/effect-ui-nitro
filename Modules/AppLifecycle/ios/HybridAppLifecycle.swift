internal import Foundation
internal import NitroLifecycleHooks
internal import NitroModules

final class HybridAppLifecycle: HybridAppLifecycleSpec {
  var appDelegateSubscribers: [String] {
    onMain { NitroLifecycleSubscribers.app.map { String(describing: type(of: $0)) } }
  }

  var sceneDelegateSubscribers: [String] {
    onMain { NitroLifecycleSubscribers.scene.map { String(describing: type(of: $0)) } }
  }

  // The subscribers are main-actor state; JavaScript may read from another thread.
  private func onMain(_ body: @MainActor () -> [String]) -> [String] {
    if Thread.isMainThread { return MainActor.assumeIsolated(body) }
    return DispatchQueue.main.sync { MainActor.assumeIsolated(body) }
  }
}
