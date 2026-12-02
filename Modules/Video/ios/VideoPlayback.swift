internal import AVFoundation
internal import Foundation
internal import NitroModules

/// One view's AVPlayer. The player exists while the view is in a window:
/// `start` opens the source, `stop` releases the player and remembers the
/// time, so coming back opens it again where it was. The props are kept
/// here and applied to each new player. Main thread only.
final class VideoPlayback {
  var onStatusChange: ((VideoStatus) -> Void)?
  var onError: ((String) -> Void)?
  var onPlayingChange: ((Bool) -> Void)?
  var onTimeUpdate: ((VideoTimeUpdate) -> Void)?
  var onPlayToEnd: (() -> Void)?
  /// Each new player, and nil when it's released, for the view to show.
  var onPlayerChange: ((AVPlayer?) -> Void)?

  var source: String? {
    didSet {
      guard source != oldValue else { return }
      resumeAt = .zero
      if active { open() }
    }
  }

  var playing = false {
    didSet {
      if playing != oldValue { applyPlaying() }
    }
  }

  var muted = false {
    didSet {
      player?.isMuted = muted
      if !muted, playing { Self.activateAudioSession() }
    }
  }

  var loop = false

  var timeUpdateInterval: Double = 1 {
    didSet {
      if timeUpdateInterval != oldValue { installTimeObserver() }
    }
  }

  private var player: AVPlayer?
  private var active = false
  private var resumeAt: CMTime = .zero
  // nil once an error is reported, so the next status is reported whatever it is.
  private var status: VideoStatus? = .idle
  private var failed = false
  private var isPlaying = false
  private var observations: [NSKeyValueObservation] = []
  private var endObserver: (any NSObjectProtocol)?
  private var timeObserver: Any?
  private var pendingSeek: ((Result<Double, any Error>) -> Void)?
  // Bumped by each seek and each release, so a stale completion is ignored.
  private var seekGeneration = 0

  func start() {
    guard !active else { return }
    active = true
    open()
  }

  func stop() {
    guard active else { return }
    active = false
    if let player { resumeAt = player.currentTime() }
    release()
    reportStatus(.idle)
    reportPlaying(false)
  }

  /// Seeks exactly, and completes with the time reached.
  func seek(to seconds: Double, completion: @escaping (Result<Double, any Error>) -> Void) {
    guard let player, let item = player.currentItem, !failed, item.status == .readyToPlay else {
      return completion(.failure(RuntimeError("The video hasn't loaded, so it can't seek.")))
    }
    var target = max(seconds.isFinite ? seconds : 0, 0)
    if item.duration.isNumeric { target = min(target, item.duration.seconds) }
    pendingSeek?(.failure(RuntimeError("Another seek replaced this one.")))
    seekGeneration += 1
    let generation = seekGeneration
    pendingSeek = completion
    let time = CMTime(seconds: target, preferredTimescale: 600)
    player.seek(to: time, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] finished in
      DispatchQueue.main.async {
        guard let self, generation == self.seekGeneration, let pending = self.pendingSeek else { return }
        self.pendingSeek = nil
        if finished, let player = self.player {
          pending(.success(max(player.currentTime().seconds, 0)))
          self.reportTime()
        } else {
          pending(.failure(RuntimeError("The seek was interrupted.")))
        }
      }
    }
  }

  // MARK: - Player

  private func open() {
    release()
    guard let source else {
      reportStatus(.idle)
      reportPlaying(false)
      return
    }
    guard let url = URL(string: source), let scheme = url.scheme?.lowercased(),
      ["https", "http", "file"].contains(scheme)
    else {
      return fail("\"\(source)\" isn't an http(s) or file URL.")
    }
    let item = AVPlayerItem(url: url)
    let player = AVPlayer(playerItem: item)
    player.isMuted = muted
    self.player = player
    observe(player, item)
    installTimeObserver()
    if resumeAt > .zero {
      player.seek(to: resumeAt, toleranceBefore: .zero, toleranceAfter: .zero)
    }
    onPlayerChange?(player)
    updateStatus()
    applyPlaying()
  }

  /// Drops the player and everything watching it, without reporting.
  private func release() {
    seekGeneration += 1
    pendingSeek?(.failure(RuntimeError("The video was closed before the seek finished.")))
    pendingSeek = nil
    observations.forEach { $0.invalidate() }
    observations = []
    if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
    endObserver = nil
    if let timeObserver, let player { player.removeTimeObserver(timeObserver) }
    timeObserver = nil
    failed = false
    guard let player else { return }
    player.pause()
    player.replaceCurrentItem(with: nil)
    self.player = nil
    onPlayerChange?(nil)
  }

  private func observe(_ player: AVPlayer, _ item: AVPlayerItem) {
    // KVO may call back off the main thread; the player is only touched on it.
    let update: () -> Void = { [weak self, weak player] in
      DispatchQueue.main.async {
        guard let self, let player, player === self.player else { return }
        self.updateStatus()
        // The rate is the intent: it stays up while buffering, and drops on pause, the end and errors.
        self.reportPlaying(player.rate != 0)
      }
    }
    observations = [
      item.observe(\.status) { _, _ in update() },
      player.observe(\.status) { _, _ in update() },
      player.observe(\.timeControlStatus) { _, _ in update() },
      player.observe(\.rate) { _, _ in update() },
    ]
    endObserver = NotificationCenter.default.addObserver(
      forName: AVPlayerItem.didPlayToEndTimeNotification, object: item, queue: .main
    ) { [weak self] _ in
      guard let self, let player = self.player else { return }
      self.onPlayToEnd?()
      if self.loop {
        player.seek(to: .zero)
        player.play()
      }
    }
  }

  private func installTimeObserver() {
    if let timeObserver, let player { player.removeTimeObserver(timeObserver) }
    timeObserver = nil
    guard let player, timeUpdateInterval > 0 else { return }
    let interval = CMTime(seconds: timeUpdateInterval, preferredTimescale: 600)
    timeObserver = player.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self] _ in
      self?.reportTime()
    }
  }

  private func applyPlaying() {
    guard let player, !failed else { return }
    guard playing else { return player.pause() }
    if !muted { Self.activateAudioSession() }
    // Playing again after the end starts over, as the platform players.
    if let item = player.currentItem, item.duration.isNumeric, player.currentTime() >= item.duration {
      player.seek(to: .zero)
    }
    player.play()
  }

  private func updateStatus() {
    guard !failed, let player, let item = player.currentItem else { return }
    if item.status == .failed || player.status == .failed {
      let error = item.error ?? player.error
      return fail(error.map(Self.describe) ?? "The video couldn't be played.")
    }
    // Starting to play waits a moment while AVPlayer measures the network; that isn't buffering.
    let buffering =
      player.timeControlStatus == .waitingToPlayAtSpecifiedRate
      && player.reasonForWaitingToPlay != .evaluatingBufferingRate
    let next: VideoStatus = item.status == .readyToPlay && !buffering ? .readytoplay : .loading
    let loaded = next == .readytoplay && status != .readytoplay
    reportStatus(next)
    // Report the duration as soon as it's known, even while paused.
    if loaded { reportTime() }
  }

  private func fail(_ message: String) {
    failed = true
    player?.pause()
    status = nil
    reportPlaying(false)
    onError?(message)
  }

  private func reportTime() {
    guard let player, let item = player.currentItem else { return }
    let now = player.currentTime()
    let current = now.isNumeric ? max(now.seconds, 0) : 0
    let duration = item.duration.isNumeric ? item.duration.seconds : 0
    let buffered = item.loadedTimeRanges
      .map(\.timeRangeValue)
      .first { $0.containsTime(now) }
      .map { $0.end.seconds } ?? current
    onTimeUpdate?(VideoTimeUpdate(currentTime: current, duration: duration, bufferedPosition: buffered))
  }

  private func reportStatus(_ next: VideoStatus) {
    guard next != status else { return }
    status = next
    onStatusChange?(next)
  }

  private func reportPlaying(_ next: Bool) {
    guard next != isPlaying else { return }
    isPlaying = next
    onPlayingChange?(next)
    // Where it stopped, so a paused model shows the right time.
    if !next { reportTime() }
  }

  /// The underlying cause's message where AVFoundation has one (an HTTP 404, an unsupported format).
  private static func describe(_ error: any Error) -> String {
    let error = error as NSError
    if let underlying = error.userInfo[NSUnderlyingErrorKey] as? NSError {
      return "\(error.localizedDescription) (\(underlying.localizedDescription))"
    }
    return error.localizedDescription
  }

  // Video plays its sound with the ringer switched off, as Expo's player does.
  private static func activateAudioSession() {
    let session = AVAudioSession.sharedInstance()
    guard session.category != .playback else { return }
    try? session.setCategory(.playback, mode: .moviePlayback)
    try? session.setActive(true)
  }
}
