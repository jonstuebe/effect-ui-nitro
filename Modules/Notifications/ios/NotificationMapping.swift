internal import Foundation
internal import NitroModules
internal import UserNotifications

/// Converts between the spec's structs and UserNotifications. The request's
/// own trigger is kept in `userInfo`, so listing gives back what was asked
/// for rather than iOS's rewritten calendar trigger.
enum NotificationMapping {
  private static let dataKey = "app.notifications.data"
  private static let triggerKey = "app.notifications.trigger"

  static func content(_ content: NotificationContent, trigger: NotificationTrigger?) -> UNMutableNotificationContent {
    let native = UNMutableNotificationContent()
    native.title = content.title
    native.body = content.body ?? ""
    if content.sound { native.sound = .default }
    if let badge = content.badge { native.badge = NSNumber(value: Int(badge)) }
    var userInfo: [String: Any] = [:]
    if let data = content.data { userInfo[dataKey] = data }
    if let trigger {
      var stored: [String: Any] = ["type": trigger.type.stringValue]
      stored["seconds"] = trigger.seconds
      stored["date"] = trigger.date
      stored["hour"] = trigger.hour
      stored["minute"] = trigger.minute
      userInfo[triggerKey] = stored
    }
    native.userInfo = userInfo
    return native
  }

  static func content(_ native: UNNotificationContent) -> NotificationContent {
    NotificationContent(
      title: native.title,
      body: native.body.isEmpty ? nil : native.body,
      data: native.userInfo[dataKey] as? String,
      sound: native.sound != nil,
      badge: native.badge?.doubleValue
    )
  }

  static func trigger(_ native: UNNotificationContent) -> NotificationTrigger? {
    guard let stored = native.userInfo[triggerKey] as? [String: Any],
          let type = (stored["type"] as? String).flatMap(TriggerType.init(fromString:)) else { return nil }
    return NotificationTrigger(
      type: type,
      seconds: stored["seconds"] as? Double,
      date: stored["date"] as? Double,
      hour: stored["hour"] as? Double,
      minute: stored["minute"] as? Double
    )
  }

  static func delivered(_ notification: UNNotification) -> DeliveredNotification {
    DeliveredNotification(
      identifier: notification.request.identifier,
      content: content(notification.request.content),
      date: notification.date.timeIntervalSince1970 * 1000
    )
  }

  /// The UserNotifications trigger, or nil to deliver now. Throws for one
  /// that would never fire, which iOS would otherwise accept or crash on.
  static func nativeTrigger(_ trigger: NotificationTrigger?) throws -> UNNotificationTrigger? {
    guard let trigger else { return nil }
    switch trigger.type {
    case .seconds:
      guard let seconds = trigger.seconds, seconds > 0 else {
        throw RuntimeError("A seconds trigger needs seconds above 0.")
      }
      return UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false)
    case .date:
      guard let date = trigger.date else { throw RuntimeError("A date trigger needs a date.") }
      let when = Date(timeIntervalSince1970: date / 1000)
      guard when > Date() else { throw RuntimeError("That date has passed: \(ISO8601DateFormatter().string(from: when)).") }
      let components = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second, .nanosecond], from: when)
      return UNCalendarNotificationTrigger(dateMatching: components, repeats: false)
    case .daily:
      guard let hour = trigger.hour, let minute = trigger.minute,
            (0...23).contains(hour), (0...59).contains(minute),
            hour.rounded() == hour, minute.rounded() == minute else {
        throw RuntimeError("A daily trigger needs a whole hour from 0 to 23 and minute from 0 to 59.")
      }
      return UNCalendarNotificationTrigger(dateMatching: DateComponents(hour: Int(hour), minute: Int(minute)), repeats: true)
    }
  }
}
