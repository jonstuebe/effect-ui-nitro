internal import AVFoundation
internal import Foundation
internal import NitroModules

/// Playback, recording and the audio session: a port of expo-audio's iOS
/// module. Players are `AVPlayer`s keyed by the app's ids, the recorder is an
/// `AVAudioRecorder`, and `AVAudioSession` carries the mode. Like the app's
/// UIKit code, every call and listener runs on the main thread.
final class HybridAudio: HybridAudioSpec {
  private var mode = AudioSessionMode()
  private var modeApplied = false
  private var players: [String: AudioPlayerEntry] = [:]
  private var playerListeners: [String: [UUID: any Callback<(PlayerStatus), Void>]] = [:]

  private var recording: AudioRecorderSession?
  private var isPaused = false
  private var lastRecording: (url: String, durationMillis: Double)?
  private var recorderListeners: [UUID: (callback: any Callback<(RecorderStatus), Void>, timer: Timer)] = [:]

  deinit {
    players.values.forEach { $0.release() }
    recorderListeners.values.forEach { $0.timer.invalidate() }
  }

  // MARK: Audio session

  func setAudioMode(mode: AudioMode) throws -> any Promise<Void> {
    let next = self.mode.merging(mode)
    do {
      try next.apply()
    } catch {
      return Promise_void.rejected(with: RuntimeError("The audio session refused the mode: \(error.localizedDescription)"))
    }
    self.mode = next
    modeApplied = true
    // As expo-audio does: a recording can't outlive the mode that allowed it.
    if !next.allowsRecording, recording != nil { abandonRecording() }
    return Promise_void.resolved()
  }

  /// Applies the default mode the first time audio is used, so playback
  /// isn't silenced by the switch before the app chooses a mode.
  private func activateSession() {
    if !modeApplied {
      try? mode.apply()
      modeApplied = true
    }
    try? AVAudioSession.sharedInstance().setActive(true)
  }

  // MARK: Players

  func load(id: String, uri: String, updateIntervalMs: Double) throws -> any Promise<PlayerStatus> {
    let url: URL
    do {
      url = try URL.audioSource(uri)
    } catch {
      return Promise___Audio__PlayerStatus.rejected(with: error)
    }
    players.removeValue(forKey: id)?.release()
    activateSession()
    let player = AudioPlayerEntry(id: id, url: url, updateIntervalMs: updateIntervalMs) { [weak self] status in
      self?.emit(status)
    }
    players[id] = player
    let promise = Promise___Audio__PlayerStatus.pending()
    player.whenLoaded { result in
      switch result {
      case .success(let status): promise.resolve(result: status)
      case .failure(let error): promise.reject(error: error)
      }
    }
    return promise
  }

  func play(id: String) throws {
    let player = try self.player(id)
    activateSession()
    player.play()
  }

  func pause(id: String) throws {
    try player(id).pause()
  }

  func seekTo(id: String, seconds: Double) throws -> any Promise<Void> {
    guard seconds.isFinite else { throw RuntimeError("Seek to a number of seconds, not \(seconds).") }
    let promise = Promise_void.pending()
    try player(id).seek(to: seconds) { promise.resolve() }
    return promise
  }

  func setVolume(id: String, volume: Double) throws {
    guard (0...1).contains(volume) else { throw RuntimeError("Volume goes from 0 to 1, not \(volume).") }
    try player(id).setVolume(volume)
  }

  func setLoop(id: String, loop: Bool) throws {
    try player(id).setLoop(loop)
  }

  func setPlaybackRate(id: String, rate: Double) throws {
    guard (0.5...2).contains(rate) else { throw RuntimeError("The playback rate goes from 0.5 to 2, not \(rate).") }
    try player(id).setRate(rate)
  }

  func release(id: String) throws {
    players.removeValue(forKey: id)?.release()
  }

  func getStatus(id: String) throws -> PlayerStatus {
    try player(id).status()
  }

  func addPlayerListener(id: String, onStatus: any Callback<(PlayerStatus), Void>) throws -> ListenerSubscription {
    let key = UUID()
    playerListeners[id, default: [:]][key] = onStatus
    return ListenerSubscription(remove: .native { [weak self] in
      DispatchQueue.main.async { self?.playerListeners[id]?.removeValue(forKey: key) }
    })
  }

  private func player(_ id: String) throws -> AudioPlayerEntry {
    guard let player = players[id] else {
      throw RuntimeError("There's no player \"\(id)\". Load it first.")
    }
    return player
  }

  private func emit(_ status: PlayerStatus) {
    guard players[status.id] != nil, let listeners = playerListeners[status.id] else { return }
    for listener in listeners.values { listener.callAndForget(status) }
  }

  // MARK: Recorder

  func startRecording(options: RecordingOptions) throws -> any Promise<Void> {
    guard recording == nil else {
      return Promise_void.rejected(with: RuntimeError("A recording is already running. Stop it first."))
    }
    guard mode.allowsRecording else {
      return Promise_void.rejected(
        with: RuntimeError("Recording isn't allowed by the audio mode. Set allowsRecording: true first.")
      )
    }
    guard AVAudioSession.recordPermissionGranted else {
      return Promise_void.rejected(with: RuntimeError("The microphone permission isn't granted."))
    }
    do {
      activateSession()
      let session = try AudioRecorderSession(options: options)
      try session.start()
      session.onInterrupted = { [weak self, weak session] in
        guard let self, let session, recording === session else { return }
        abandonRecording()
      }
      recording = session
      isPaused = false
      lastRecording = (session.url.absoluteString, 0)
    } catch {
      return Promise_void.rejected(with: error)
    }
    emitRecorderStatus()
    return Promise_void.resolved()
  }

  func pauseRecording() throws {
    guard let recording, !isPaused else { throw RuntimeError("Nothing is recording.") }
    recording.pause()
    isPaused = true
    emitRecorderStatus()
  }

  func resumeRecording() throws {
    guard let recording, isPaused else { throw RuntimeError("No recording is paused.") }
    guard recording.resume() else { throw RuntimeError("The recording couldn't resume.") }
    isPaused = false
    emitRecorderStatus()
  }

  func stopRecording() throws -> any Promise<Recording> {
    guard let session = recording else {
      return Promise___Audio__Recording.rejected(with: RuntimeError("Nothing is recording."))
    }
    let promise = Promise___Audio__Recording.pending()
    recording = nil
    isPaused = false
    session.stop { [weak self] result in
      switch result {
      case .success(let finished):
        self?.lastRecording = (finished.uri, finished.durationMillis)
        promise.resolve(result: finished)
      case .failure(let error):
        self?.lastRecording = nil
        promise.reject(error: error)
      }
      self?.emitRecorderStatus()
    }
    lastRecording = (session.url.absoluteString, session.durationMillis)
    emitRecorderStatus()
    return promise
  }

  func getRecorderStatus() throws -> RecorderStatus {
    recorderStatus()
  }

  func addRecorderListener(intervalMs: Double, onStatus: any Callback<(RecorderStatus), Void>) throws
    -> ListenerSubscription
  {
    let key = UUID()
    let interval = max(intervalMs.isFinite ? intervalMs : 0, 50) / 1000
    let timer = Timer.scheduledTimer(withTimeInterval: interval, repeats: true) { [weak self] _ in
      guard let self, recording != nil else { return }
      onStatus.callAndForget(recorderStatus())
    }
    recorderListeners[key] = (onStatus, timer)
    onStatus.callAndForget(recorderStatus())
    return ListenerSubscription(remove: .native { [weak self] in
      DispatchQueue.main.async { self?.recorderListeners.removeValue(forKey: key)?.timer.invalidate() }
    })
  }

  private func recorderStatus() -> RecorderStatus {
    RecorderStatus(
      isRecording: recording?.isRecording ?? false,
      isPaused: recording != nil && isPaused,
      durationMillis: recording?.durationMillis ?? lastRecording?.durationMillis ?? 0,
      metering: recording?.metering,
      url: recording?.url.absoluteString ?? lastRecording?.url
    )
  }

  private func emitRecorderStatus() {
    let status = recorderStatus()
    for listener in recorderListeners.values { listener.callback.callAndForget(status) }
  }

  /// Ends a recording the system or the mode stopped, keeping what was written.
  private func abandonRecording() {
    guard let session = recording else { return }
    recording = nil
    isPaused = false
    lastRecording = (session.url.absoluteString, session.durationMillis)
    session.stop { _ in }
    emitRecorderStatus()
  }
}
