internal import Foundation
internal import NitroModules
internal import UIKit
internal import UserNotifications

/// Local notifications through `UNUserNotificationCenter`, as
/// expo-notifications does on iOS. Foreground presentation, delivery and
/// taps go through `CenterDelegate`, which the app delegate installs at
/// launch (see `NotificationsDelegate`).
final class HybridNotifications: HybridNotificationsSpec {
  private var center: UNUserNotificationCenter { .current() }

  override init() throws {
    try super.init()
    // JavaScript makes one of these per runtime; listeners from a previous one are stale.
    CenterDelegate.shared.removeAllListeners()
    // In case the app delegate didn't: everything but the launch tap still works.
    DispatchQueue.main.async { CenterDelegate.shared.install() }
  }

  func scheduleNotification(request: NotificationRequest) throws -> any Promise<String> {
    let trigger = try NotificationMapping.nativeTrigger(request.trigger)
    let identifier = request.identifier ?? UUID().uuidString
    let native = UNNotificationRequest(
      identifier: identifier,
      content: NotificationMapping.content(request.content, trigger: request.trigger),
      trigger: trigger
    )
    return .async {
      try await self.center.add(native)
      return identifier
    }
  }

  func cancelScheduledNotification(identifier: String) throws -> any Promise<Void> {
    center.removePendingNotificationRequests(withIdentifiers: [identifier])
    return .resolved()
  }

  func cancelAllScheduledNotifications() throws -> any Promise<Void> {
    center.removeAllPendingNotificationRequests()
    return .resolved()
  }

  func getAllScheduledNotifications() throws -> any Promise<[NotificationRequest]> {
    return .async {
      await self.center.pendingNotificationRequests().map { request in
        NotificationRequest(
          identifier: request.identifier,
          content: NotificationMapping.content(request.content),
          trigger: NotificationMapping.trigger(request.content),
          channelId: nil
        )
      }
    }
  }

  func dismissAllNotifications() throws -> any Promise<Void> {
    center.removeAllDeliveredNotifications()
    return .resolved()
  }

  func setForegroundPresentation(presentation: ForegroundPresentation) throws {
    CenterDelegate.shared.setPresentation(presentation)
  }

  func addReceivedListener(listener: any Callback<(DeliveredNotification), Void>) throws -> ListenerSubscription {
    let remove = CenterDelegate.shared.addReceivedListener(listener)
    return ListenerSubscription(remove: .native { remove() })
  }

  func addResponseListener(listener: any Callback<(NotificationResponse), Void>) throws -> ListenerSubscription {
    let remove = CenterDelegate.shared.addResponseListener(listener)
    return ListenerSubscription(remove: .native { remove() })
  }

  func getLastNotificationResponse() throws -> any Promise<NotificationResponse?> {
    return .resolved(with: CenterDelegate.shared.lastResponse)
  }

  func getBadgeCount() throws -> any Promise<Double> {
    return .async {
      await MainActor.run { Double(UIApplication.shared.applicationIconBadgeNumber) }
    }
  }

  func setBadgeCount(count: Double) throws -> any Promise<Void> {
    guard count >= 0, count.rounded() == count else { throw RuntimeError("A badge count is a whole number, 0 or more.") }
    return .async { try await self.center.setBadgeCount(Int(count)) }
  }

  // iOS has no channels. Like Expo, these do nothing there, so the same
  // setup code runs on both platforms.
  func setNotificationChannel(channel: NotificationChannel) throws -> any Promise<Void> {
    return .resolved()
  }

  func deleteNotificationChannel(id: String) throws -> any Promise<Void> {
    return .resolved()
  }

  func getNotificationChannels() throws -> any Promise<[NotificationChannel]> {
    return .resolved(with: [])
  }
}
