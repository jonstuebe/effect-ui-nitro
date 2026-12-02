internal import NitroModules
internal import UIKit

/// The UIKit feedback generators. Like the rest of the app's UIKit code, the
/// methods run on the main thread, where the host calls them, and the
/// generators need it.
///
/// A fresh generator per call, as expo-haptics does: these are one-off
/// taps, and a kept generator would hold the Taptic Engine awake.
final class HybridHaptics: HybridHapticsSpec {
  func impact(style: ImpactFeedbackStyle) throws {
    let generator = UIImpactFeedbackGenerator(style: style.feedbackStyle)
    generator.prepare()
    generator.impactOccurred()
  }

  func notification(type: NotificationFeedbackType) throws {
    let generator = UINotificationFeedbackGenerator()
    generator.prepare()
    generator.notificationOccurred(type.feedbackType)
  }

  func selection() throws {
    let generator = UISelectionFeedbackGenerator()
    generator.prepare()
    generator.selectionChanged()
  }
}
