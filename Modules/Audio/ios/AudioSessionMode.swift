internal import AVFoundation
internal import Foundation

/// The app's `AVAudioSession` settings, resolved from `AudioMode`. The
/// category and options follow expo-audio's `setAudioMode`.
struct AudioSessionMode {
  var playsInSilentMode = true
  var interruptionMode: InterruptionMode = .mixwithothers
  var allowsRecording = false

  /// This mode with the fields `mode` sets replaced.
  func merging(_ mode: AudioMode) -> AudioSessionMode {
    var next = self
    if let value = mode.playsInSilentMode { next.playsInSilentMode = value }
    if let value = mode.interruptionMode { next.interruptionMode = value }
    if let value = mode.allowsRecording { next.allowsRecording = value }
    return next
  }

  func apply() throws {
    let session = AVAudioSession.sharedInstance()
    // Recording needs `playAndRecord`, which plays in silent mode too.
    guard playsInSilentMode || allowsRecording else {
      // `ambient` mixes with other audio and follows the silent switch.
      try session.setCategory(interruptionMode == .donotmix ? .soloAmbient : .ambient, mode: .default, options: [])
      return
    }
    var options: AVAudioSession.CategoryOptions = []
    switch interruptionMode {
    case .mixwithothers: options.insert(.mixWithOthers)
    case .duckothers: options.insert(.duckOthers)
    case .donotmix: break
    }
    if allowsRecording {
      // Without it, playAndRecord plays through the earpiece.
      options.insert(.defaultToSpeaker)
      #if compiler(>=6.2)
      options.insert(.allowBluetoothHFP)
      #else
      options.insert(.allowBluetooth)
      #endif
    }
    try session.setCategory(allowsRecording ? .playAndRecord : .playback, mode: .default, options: options)
  }
}
