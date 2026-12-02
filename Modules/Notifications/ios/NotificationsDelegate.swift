internal import Foundation
internal import NitroModules
internal import UserNotifications

/// Installs this module's `UNUserNotificationCenterDelegate`. Call it from
/// the app delegate's `didFinishLaunching`, before `super`: iOS hands the
/// tap that launched the app to the delegate set by then, and JavaScript
/// only creates `HybridNotifications` later. Without it, the module installs
/// the delegate itself when JavaScript first uses it, and only that launch
/// tap is missed.
public enum NotificationsDelegate {
  public static func install() {
    CenterDelegate.shared.install()
  }
}

/// Decides how a notification shows in the foreground, and keeps the
/// listeners for delivered and tapped notifications. Process-wide, like
/// `UNUserNotificationCenter.delegate` itself, so it outlives a JavaScript
/// reload. A tap with no listener yet is kept as the last response.
final class CenterDelegate: NSObject, UNUserNotificationCenterDelegate {
  static let shared = CenterDelegate()

  private let lock = NSLock()
  private var presentation = ForegroundPresentation(show: false, sound: false, badge: false)
  private var receivedListeners: [UUID: any Callback<(DeliveredNotification), Void>] = [:]
  private var responseListeners: [UUID: any Callback<(NotificationResponse), Void>] = [:]
  private(set) var lastResponse: NotificationResponse? {
    get { lock.withLock { _lastResponse } }
    set { lock.withLock { _lastResponse = newValue } }
  }
  private var _lastResponse: NotificationResponse?

  func install() {
    let center = UNUserNotificationCenter.current()
    if center.delegate !== self { center.delegate = self }
  }

  /// Drops every listener. A new JavaScript runtime (a reload) creates a new
  /// `HybridNotifications`, and the old runtime's callbacks must not be called.
  func removeAllListeners() {
    lock.withLock {
      receivedListeners.removeAll()
      responseListeners.removeAll()
    }
  }

  func setPresentation(_ presentation: ForegroundPresentation) {
    lock.withLock { self.presentation = presentation }
  }

  func addReceivedListener(_ listener: any Callback<(DeliveredNotification), Void>) -> () -> Void {
    let id = UUID()
    lock.withLock { receivedListeners[id] = listener }
    return { [weak self] in _ = self?.lock.withLock { self?.receivedListeners.removeValue(forKey: id) } }
  }

  func addResponseListener(_ listener: any Callback<(NotificationResponse), Void>) -> () -> Void {
    let id = UUID()
    lock.withLock { responseListeners[id] = listener }
    return { [weak self] in _ = self?.lock.withLock { self?.responseListeners.removeValue(forKey: id) } }
  }

  // iOS asks here only while the app is in the foreground; otherwise the
  // system shows the notification itself.
  func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    let (presentation, listeners) = lock.withLock { (presentation, Array(receivedListeners.values)) }
    var options: UNNotificationPresentationOptions = []
    if presentation.show { options.formUnion([.banner, .list]) }
    if presentation.sound { options.insert(.sound) }
    if presentation.badge { options.insert(.badge) }
    completionHandler(options)
    let delivered = NotificationMapping.delivered(notification)
    for listener in listeners { listener.callAndForget(delivered) }
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    let action = response.actionIdentifier == UNNotificationDefaultActionIdentifier ? "default" : response.actionIdentifier
    let mapped = NotificationResponse(notification: NotificationMapping.delivered(response.notification), actionIdentifier: action)
    let listeners = lock.withLock {
      _lastResponse = mapped
      return Array(responseListeners.values)
    }
    for listener in listeners { listener.callAndForget(mapped) }
    completionHandler()
  }
}
