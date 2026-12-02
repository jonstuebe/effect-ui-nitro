internal import Foundation

/// One sensor's listeners, multiplexed onto a single native feed. The feed
/// runs while any listener does, at the shortest interval any asked for, and
/// each listener gets readings no more often than its own interval.
///
/// Every method runs on the module's serial queue, which is also where
/// CoreMotion delivers, so the state needs no lock.
final class SensorChannel<Reading>: @unchecked Sendable {
  private struct Listener {
    let interval: TimeInterval
    let onReading: (Reading) -> Void
    let onError: (String) -> Void
    var lastTimestamp: TimeInterval?
  }

  private var listeners: [UUID: Listener] = [:]
  private var runningInterval: TimeInterval?
  /// Starts the feed, or changes its interval when it's already running.
  private let start: (_ interval: TimeInterval, _ isRunning: Bool) -> Void
  private let stop: () -> Void

  init(start: @escaping (_ interval: TimeInterval, _ isRunning: Bool) -> Void, stop: @escaping () -> Void) {
    self.start = start
    self.stop = stop
  }

  func add(
    id: UUID,
    interval: TimeInterval,
    onReading: @escaping (Reading) -> Void,
    onError: @escaping (String) -> Void
  ) {
    listeners[id] = Listener(interval: interval, onReading: onReading, onError: onError)
    restart()
  }

  func remove(id: UUID) {
    guard listeners.removeValue(forKey: id) != nil else { return }
    restart()
  }

  func send(_ reading: Reading, timestamp: TimeInterval) {
    for (id, listener) in listeners {
      // A little slack, so a feed running at exactly this interval isn't
      // thinned to every other reading by jitter.
      if let last = listener.lastTimestamp, timestamp - last < listener.interval * 0.9 { continue }
      listeners[id]?.lastTimestamp = timestamp
      listener.onReading(reading)
    }
  }

  /// The feed failed and has stopped: tells every listener and drops them.
  func fail(_ message: String) {
    let failed = listeners.values
    listeners = [:]
    restart()
    for listener in failed { listener.onError(message) }
  }

  func removeAll() {
    listeners = [:]
    restart()
  }

  private func restart() {
    guard let interval = listeners.values.map(\.interval).min() else {
      if runningInterval != nil { stop() }
      runningInterval = nil
      return
    }
    guard interval != runningInterval else { return }
    start(interval, runningInterval != nil)
    runningInterval = interval
  }
}
