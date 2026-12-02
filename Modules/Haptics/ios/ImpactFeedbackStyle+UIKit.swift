internal import UIKit

extension ImpactFeedbackStyle {
  var feedbackStyle: UIImpactFeedbackGenerator.FeedbackStyle {
    switch self {
    case .light: .light
    case .medium: .medium
    case .heavy: .heavy
    case .soft: .soft
    case .rigid: .rigid
    }
  }
}
