internal import UIKit

extension NotificationFeedbackType {
  var feedbackType: UINotificationFeedbackGenerator.FeedbackType {
    switch self {
    case .success: .success
    case .warning: .warning
    case .error: .error
    }
  }
}
