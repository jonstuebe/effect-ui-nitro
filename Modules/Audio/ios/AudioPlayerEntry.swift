internal import AVFoundation
internal import Foundation
internal import NitroModules

/// One player: an `AVPlayer` for its item, and the observers that turn its
/// state into `PlayerStatus`. AVPlayer streams remote sources and plays local
/// files alike, as expo-audio's iOS player does. Lives on the main thread.
final class AudioPlayerEntry {
  let id: String
  private let player: AVPlayer
  private let item: AVPlayerItem
  private let onChange: (PlayerStatus) -> Void
  private var observations: [NSKeyValueObservation] = []
  private var notificationObservers: [NSObjectProtocol] = []
  private var timeObserver: Any?
  private var pendingLoad: ((Result<PlayerStatus, Error>) -> Void)?
  private var loop = false
  private var rate: Float = 1
  private var error: String?

  init(id: String, url: URL, updateIntervalMs: Double, onChange: @escaping (PlayerStatus) -> Void) {
    self.id = id
    self.onChange = onChange
    item = AVPlayerItem(url: url)
    player = AVPlayer(playerItem: item)

    // KVO can report on any thread; state is read on the main one.
    observations = [
      item.observe(\.status) { [weak self] _, _ in DispatchQueue.main.async { self?.itemStatusChanged() } },
      item.observe(\.duration) { [weak self] _, _ in DispatchQueue.main.async { self?.emit() } },
      player.observe(\.timeControlStatus) { [weak self] _, _ in DispatchQueue.main.async { self?.emit() } },
    ]
    let interval = CMTime(seconds: max(updateIntervalMs, 50) / 1000, preferredTimescale: 600)
    timeObserver = player.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self] _ in
      guard let self, player.timeControlStatus == .playing else { return }
      emit()
    }
    let center = NotificationCenter.default
    notificationObservers = [
      center.addObserver(forName: AVPlayerItem.didPlayToEndTimeNotification, object: item, queue: .main) { [weak self] _ in
        self?.didReachEnd()
      },
      center.addObserver(forName: AVPlayerItem.failedToPlayToEndTimeNotification, object: item, queue: .main) {
        [weak self] notification in
        let underlying = notification.userInfo?[AVPlayerItemFailedToPlayToEndTimeErrorKey] as? Error
        self?.error = underlying?.localizedDescription ?? "Playback stopped before the end."
        self?.emit()
      },
    ]
  }

  /// Completes once the item is ready to play or has failed to open.
  func whenLoaded(_ completion: @escaping (Result<PlayerStatus, Error>) -> Void) {
    switch item.status {
    case .readyToPlay: completion(.success(status()))
    case .failed: completion(.failure(RuntimeError(loadFailure())))
    default: pendingLoad = completion
    }
  }

  func play() {
    // A finished player starts again from the top, as a tap on play expects.
    if isAtEnd { player.seek(to: .zero) }
    error = nil
    player.defaultRate = rate
    player.play()
  }

  func pause() {
    player.pause()
  }

  func seek(to seconds: Double, completion: @escaping () -> Void) {
    let time = CMTime(seconds: max(seconds, 0), preferredTimescale: 600)
    player.seek(to: time, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
      DispatchQueue.main.async {
        self?.emit()
        completion()
      }
    }
  }

  func setVolume(_ volume: Double) {
    player.volume = Float(volume)
    emit()
  }

  func setLoop(_ loop: Bool) {
    self.loop = loop
    emit()
  }

  func setRate(_ rate: Double) {
    self.rate = Float(rate)
    player.defaultRate = self.rate
    if player.rate != 0 { player.rate = self.rate }
    emit()
  }

  func release() {
    player.pause()
    if let timeObserver { player.removeTimeObserver(timeObserver) }
    timeObserver = nil
    observations.forEach { $0.invalidate() }
    observations = []
    notificationObservers.forEach { NotificationCenter.default.removeObserver($0) }
    notificationObservers = []
    pendingLoad?(.failure(RuntimeError("The player \"\(id)\" was released before it loaded.")))
    pendingLoad = nil
  }

  func status(didJustFinish: Bool = false) -> PlayerStatus {
    PlayerStatus(
      id: id,
      isLoaded: item.status == .readyToPlay,
      playing: player.timeControlStatus == .playing,
      isBuffering: player.timeControlStatus == .waitingToPlayAtSpecifiedRate,
      currentTime: currentTime,
      duration: duration,
      volume: Double(player.volume),
      loop: loop,
      playbackRate: Double(rate),
      didJustFinish: didJustFinish,
      error: error
    )
  }

  private var currentTime: Double {
    let seconds = player.currentTime().seconds
    return seconds.isFinite ? max(seconds, 0) : 0
  }

  private var duration: Double {
    let seconds = item.duration.seconds
    return seconds.isFinite ? seconds : 0
  }

  private var isAtEnd: Bool {
    duration > 0 && currentTime >= duration - 0.05
  }

  private func emit(didJustFinish: Bool = false) {
    onChange(status(didJustFinish: didJustFinish))
  }

  private func itemStatusChanged() {
    switch item.status {
    case .readyToPlay:
      finishLoading(.success(status()))
    case .failed:
      error = loadFailure()
      finishLoading(.failure(RuntimeError(loadFailure())))
    default:
      break
    }
    emit()
  }

  private func finishLoading(_ result: Result<PlayerStatus, Error>) {
    let completion = pendingLoad
    pendingLoad = nil
    completion?(result)
  }

  private func loadFailure() -> String {
    let reason = item.error?.localizedDescription ?? "unknown error"
    return "The audio couldn't be opened: \(reason)"
  }

  private func didReachEnd() {
    emit(didJustFinish: true)
    guard loop else { return }
    player.seek(to: .zero)
    player.play()
  }
}
