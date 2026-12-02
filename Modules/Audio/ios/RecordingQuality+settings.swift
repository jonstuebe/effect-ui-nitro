internal import AVFoundation

extension RecordingQuality {
  /// `AVAudioRecorder` settings: AAC in an `.m4a`. `high` is expo-audio's
  /// `HIGH_QUALITY` preset; `low` is a small mono one for speech.
  var settings: [String: Any] {
    switch self {
    case .high:
      return [
        AVFormatIDKey: kAudioFormatMPEG4AAC,
        AVSampleRateKey: 44_100,
        AVNumberOfChannelsKey: 2,
        AVEncoderBitRateKey: 128_000,
        AVEncoderAudioQualityKey: AVAudioQuality.max.rawValue,
      ]
    case .low:
      return [
        AVFormatIDKey: kAudioFormatMPEG4AAC,
        AVSampleRateKey: 22_050,
        AVNumberOfChannelsKey: 1,
        AVEncoderBitRateKey: 32_000,
        AVEncoderAudioQualityKey: AVAudioQuality.medium.rawValue,
      ]
    }
  }
}
