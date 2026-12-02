internal import AVFoundation

extension AVAudioSession {
  /// Whether the person has let the app use the microphone.
  static var recordPermissionGranted: Bool {
    if #available(iOS 17.0, *) {
      return AVAudioApplication.shared.recordPermission == .granted
    }
    return sharedInstance().recordPermission == .granted
  }
}
