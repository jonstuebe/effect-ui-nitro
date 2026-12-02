internal import AVFoundation
internal import Foundation
internal import NitroModules

/// One recording: an `AVAudioRecorder` writing an `.m4a` to the cache
/// directory, as expo-audio's iOS recorder does. Lives on the main thread.
final class AudioRecorderSession: NSObject, AVAudioRecorderDelegate {
  let url: URL
  private let recorder: AVAudioRecorder
  private var pendingStop: ((Result<Recording, Error>) -> Void)?
  private var stoppedDurationMillis: Double = 0
  private var isStopped = false
  /// `AVAudioRecorder.delegate` is weak, and the owner drops the session as
  /// soon as it asks it to stop, so it keeps itself alive until it finishes.
  private var keepAlive: AudioRecorderSession?
  private var stopTimeout: DispatchWorkItem?
  /// Called when the recorder stops by itself: an encoding error, or the
  /// session taking the microphone away.
  var onInterrupted: (() -> Void)?

  init(options: RecordingOptions) throws {
    let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    url = directory.appendingPathComponent("recording-\(UUID().uuidString).m4a")
    do {
      recorder = try AVAudioRecorder(url: url, settings: options.quality.settings)
    } catch {
      throw RuntimeError("The recorder couldn't be set up: \(error.localizedDescription)")
    }
    recorder.isMeteringEnabled = options.isMeteringEnabled
    super.init()
    recorder.delegate = self
  }

  func start() throws {
    guard recorder.prepareToRecord(), recorder.record() else {
      throw RuntimeError("The recorder didn't start: the microphone may be in use by another app.")
    }
  }

  var isRecording: Bool { recorder.isRecording }

  func pause() { recorder.pause() }

  func resume() -> Bool { recorder.record() }

  /// Finishes the file; completes once the recorder has closed it, or after
  /// a few seconds if it never says so, so the caller always hears back.
  func stop(_ completion: @escaping (Result<Recording, Error>) -> Void) {
    stoppedDurationMillis = durationMillis
    isStopped = true
    pendingStop = completion
    keepAlive = self
    let timeout = DispatchWorkItem { [weak self] in
      guard let self else { return }
      let written = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize).map { $0 > 0 } ?? false
      finish(successfully: written)
    }
    stopTimeout = timeout
    DispatchQueue.main.asyncAfter(deadline: .now() + 3, execute: timeout)
    recorder.stop()
  }

  /// `currentTime` resets once stopped, so the stopped length is kept.
  var durationMillis: Double {
    isStopped ? stoppedDurationMillis : recorder.currentTime * 1000
  }

  var metering: Double? {
    guard recorder.isMeteringEnabled, recorder.isRecording else { return nil }
    recorder.updateMeters()
    return Double(recorder.averagePower(forChannel: 0))
  }

  func audioRecorderDidFinishRecording(_ recorder: AVAudioRecorder, successfully flag: Bool) {
    DispatchQueue.main.async { [self] in
      guard pendingStop != nil else {
        onInterrupted?()
        return
      }
      finish(successfully: flag)
    }
  }

  /// Settles the pending stop once, from the delegate or the timeout.
  private func finish(successfully flag: Bool) {
    stopTimeout?.cancel()
    stopTimeout = nil
    defer { keepAlive = nil }
    guard let completion = pendingStop else { return }
    pendingStop = nil
    if flag, stoppedDurationMillis > 0 {
      completion(.success(Recording(uri: url.absoluteString, durationMillis: stoppedDurationMillis)))
    } else {
      try? FileManager.default.removeItem(at: url)
      completion(.failure(RuntimeError(flag ? "Nothing was recorded." : "The recorder couldn't finish the file.")))
    }
  }

  func audioRecorderEncodeErrorDidOccur(_ recorder: AVAudioRecorder, error: Error?) {
    DispatchQueue.main.async { [self] in
      onInterrupted?()
    }
  }
}
