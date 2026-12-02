internal import EventKit
internal import Foundation
internal import NitroModules
internal import UIKit

/// Reminders through EventKit, after the reminder half of expo-calendar.
/// Its own `EKEventStore`, separate from Modules/Calendar's: the two share
/// nothing but the framework, and one store per module keeps them apart.
/// Reads and writes run on one serial queue, off the main thread.
///
/// Reminders have no write-only access: iOS 17 asks for full access only.
final class HybridReminders: HybridRemindersSpec {
  private let store = EKEventStore()
  private let queue = DispatchQueue(label: "app.reminders")
  private let lock = NSLock()
  private var listeners: [UUID: any Callback<(), Void>] = [:]
  private var observer: (any NSObjectProtocol)?

  override init() throws {
    try super.init()
    observer = NotificationCenter.default.addObserver(
      forName: .EKEventStoreChanged, object: store, queue: .main
    ) { [weak self] _ in self?.reportChange() }
  }

  deinit {
    if let observer { NotificationCenter.default.removeObserver(observer) }
  }

  func isAvailable() throws -> Bool { true }

  // MARK: Permissions

  func getPermission() throws -> any Promise<RemindersPermissionResponse> {
    .resolved(with: Self.response())
  }

  func requestPermission() throws -> any Promise<RemindersPermissionResponse> {
    let key = Self.usageDescriptionKey
    if Bundle.main.object(forInfoDictionaryKey: key) == nil {
      // iOS ends the app if it prompts without one.
      throw RuntimeError("[Failed] This app's Info.plist has no \(key), which iOS requires before asking for reminders access.")
    }
    let store = store
    let queue = queue
    return .async {
      do {
        if #available(iOS 17.0, *) {
          _ = try await store.requestFullAccessToReminders()
        } else {
          _ = try await store.requestAccess(to: .reminder)
        }
      } catch {
        throw RuntimeError("[Failed] \(error.localizedDescription)")
      }
      // A store made before access was granted doesn't see the lists until it's reset.
      queue.sync { store.reset() }
      return Self.response()
    }
  }

  private static var usageDescriptionKey: String {
    guard #available(iOS 17.0, *) else { return "NSRemindersUsageDescription" }
    return "NSRemindersFullAccessUsageDescription"
  }

  private static func response() -> RemindersPermissionResponse {
    switch EKEventStore.authorizationStatus(for: .reminder) {
    case .notDetermined: RemindersPermissionResponse(status: .undetermined, canAskAgain: true)
    case .restricted, .denied: RemindersPermissionResponse(status: .denied, canAskAgain: false)
    default:
      hasAccess() ? RemindersPermissionResponse(status: .granted, canAskAgain: true)
        : RemindersPermissionResponse(status: .denied, canAskAgain: true)
    }
  }

  private static func hasAccess() -> Bool {
    let status = EKEventStore.authorizationStatus(for: .reminder)
    if #available(iOS 17.0, *) { return status == .fullAccess }
    return status == .authorized
  }

  private static func requireAccess() throws {
    guard hasAccess() else {
      throw RuntimeError("[PermissionDenied] This needs reminders access, which the app doesn't have.")
    }
  }

  // MARK: Lists

  func getReminderLists() throws -> any Promise<[NativeReminderList]> {
    .parallel(queue) { [store] in
      try Self.requireAccess()
      let defaultId = store.defaultCalendarForNewReminders()?.calendarIdentifier
      return store.calendars(for: .reminder).map { Self.native($0, defaultId: defaultId) }
    }
  }

  func getDefaultReminderList() throws -> any Promise<NativeReminderList> {
    .parallel(queue) { [store] in
      try Self.requireAccess()
      guard let list = store.defaultCalendarForNewReminders() else {
        throw RuntimeError("[ListNotFound] There's no default list for new reminders.")
      }
      return Self.native(list, defaultId: list.calendarIdentifier)
    }
  }

  func createReminderList(list details: NewReminderList) throws -> any Promise<NativeReminderList> {
    .parallel(queue) { [store] in
      try Self.requireAccess()
      guard !details.title.trimmingCharacters(in: .whitespaces).isEmpty else {
        throw RuntimeError("[Invalid] A reminder list needs a title.")
      }
      let color = try details.color.map(Self.color(fromHex:))
      // The default list's account first, as Expo does for calendars; then a
      // local or CalDAV one. Some accounts don't take new lists, so try each.
      var sources: [EKSource] = []
      if let source = store.defaultCalendarForNewReminders()?.source { sources.append(source) }
      sources += store.sources.filter { $0.sourceType == .local || $0.sourceType == .calDAV }
      var lastError: (any Error)?
      for source in sources {
        let list = EKCalendar(for: .reminder, eventStore: store)
        list.title = details.title
        list.source = source
        if let color { list.cgColor = color }
        do {
          try store.saveCalendar(list, commit: true)
          return Self.native(list, defaultId: store.defaultCalendarForNewReminders()?.calendarIdentifier)
        } catch {
          lastError = error
        }
      }
      throw RuntimeError("[Failed] No account on this device takes a new reminder list\(lastError.map { ": \($0.localizedDescription)" } ?? ".")")
    }
  }

  func deleteReminderList(id: String) throws -> any Promise<Void> {
    .parallel(queue) { [store] in
      try Self.requireAccess()
      let list = try Self.list(id, in: store)
      guard list.allowsContentModifications, !list.isImmutable else {
        throw RuntimeError("[ReadOnly] The list \"\(list.title)\" can't be deleted.")
      }
      try Self.mapping { try store.removeCalendar(list, commit: true) }
    }
  }

  private static func list(_ id: String, in store: EKEventStore) throws -> EKCalendar {
    // `calendar(withIdentifier:)` also finds event calendars, which can't hold reminders.
    guard let list = store.calendar(withIdentifier: id), list.allowedEntityTypes.contains(.reminder) else {
      throw RuntimeError("[ListNotFound] There's no reminder list with the ID \(id).")
    }
    return list
  }

  // MARK: Reminders

  func getReminders(query: ReminderQuery) throws -> any Promise<[NativeReminder]> {
    try Self.requireAccess()
    if let start = query.startDate, let end = query.endDate, !(start.isFinite && end.isFinite && end >= start) {
      throw RuntimeError("[Invalid] The range ends before it starts.")
    }
    let store = store
    let queue = queue
    return .async {
      let predicate: NSPredicate? = queue.sync {
        var lists: [EKCalendar]?
        if !query.listIds.isEmpty {
          lists = store.calendars(for: .reminder).filter { query.listIds.contains($0.calendarIdentifier) }
          // An empty list would mean every list to EventKit.
          if lists?.isEmpty == true { return nil }
        }
        let start = query.startDate.map(Self.date)
        let end = query.endDate.map(Self.date)
        switch query.status {
        case .incomplete:
          return store.predicateForIncompleteReminders(withDueDateStarting: start, ending: end, calendars: lists)
        case .completed:
          return store.predicateForCompletedReminders(withCompletionDateStarting: start, ending: end, calendars: lists)
        case .all:
          return store.predicateForReminders(in: lists)
        }
      }
      guard let predicate else { return [] }
      // Converted inside the callback: EKReminder isn't Sendable.
      let reminders: [NativeReminder] = await withCheckedContinuation { continuation in
        store.fetchReminders(matching: predicate) { reminders in
          continuation.resume(returning: Self.sorted(reminders ?? [], status: query.status).map(Self.native))
        }
      }
      return reminders
    }
  }

  /// Incomplete ones by due date (undated last), completed ones newest first, as the Reminders app does.
  private static func sorted(_ reminders: [EKReminder], status: ReminderStatus) -> [EKReminder] {
    let due = { (reminder: EKReminder) in resolve(reminder.dueDateComponents) ?? .distantFuture }
    switch status {
    case .completed:
      return reminders.sorted { ($0.completionDate ?? .distantPast) > ($1.completionDate ?? .distantPast) }
    case .incomplete, .all:
      return reminders.sorted {
        if $0.isCompleted != $1.isCompleted { return !$0.isCompleted }
        return due($0) < due($1)
      }
    }
  }

  func getReminder(id: String) throws -> any Promise<NativeReminder> {
    .parallel(queue) { [store] in
      try Self.requireAccess()
      return Self.native(try Self.find(id, in: store))
    }
  }

  func createReminder(details: ReminderDetails) throws -> any Promise<NativeReminder> {
    .parallel(queue) { [store] in
      try Self.requireAccess()
      guard let title = details.title, !title.trimmingCharacters(in: .whitespaces).isEmpty else {
        throw RuntimeError("[Invalid] A new reminder needs a title.")
      }
      let reminder = EKReminder(eventStore: store)
      if details.listId == nil {
        guard let list = store.defaultCalendarForNewReminders() else {
          throw RuntimeError("[ListNotFound] There's no default list for new reminders.")
        }
        reminder.calendar = list
      }
      try Self.apply(details, to: reminder, in: store)
      try Self.mapping { try store.save(reminder, commit: true) }
      return Self.native(reminder)
    }
  }

  func updateReminder(id: String, details: ReminderDetails) throws -> any Promise<NativeReminder> {
    .parallel(queue) { [store] in
      try Self.requireAccess()
      if let title = details.title, title.trimmingCharacters(in: .whitespaces).isEmpty {
        throw RuntimeError("[Invalid] A reminder needs a title.")
      }
      let reminder = try Self.find(id, in: store)
      guard reminder.calendar?.allowsContentModifications != false else {
        throw RuntimeError("[ReadOnly] The reminder is in a list that can't be changed.")
      }
      try Self.apply(details, to: reminder, in: store)
      try Self.mapping { try store.save(reminder, commit: true) }
      return Self.native(reminder)
    }
  }

  func deleteReminder(id: String) throws -> any Promise<Void> {
    .parallel(queue) { [store] in
      try Self.requireAccess()
      let reminder = try Self.find(id, in: store)
      guard reminder.calendar?.allowsContentModifications != false else {
        throw RuntimeError("[ReadOnly] The reminder is in a list that can't be changed.")
      }
      try Self.mapping { try store.remove(reminder, commit: true) }
    }
  }

  private static func find(_ id: String, in store: EKEventStore) throws -> EKReminder {
    guard let reminder = store.calendarItem(withIdentifier: id) as? EKReminder else {
      throw RuntimeError("[ReminderNotFound] There's no reminder with the ID \(id).")
    }
    return reminder
  }

  /// Sets the fields `details` has. Fails before anything changes in the store.
  private static func apply(_ details: ReminderDetails, to reminder: EKReminder, in store: EKEventStore) throws {
    var list: EKCalendar?
    if let listId = details.listId {
      list = try Self.list(listId, in: store)
      guard list?.allowsContentModifications == true else {
        throw RuntimeError("[ReadOnly] The list \"\(list?.title ?? listId)\" can't be changed.")
      }
    }
    var url: URL?
    if let text = details.url, !text.isEmpty {
      guard let parsed = URL(string: text), parsed.scheme != nil else {
        throw RuntimeError("[Invalid] \"\(text)\" isn't a URL.")
      }
      url = parsed
    }
    for value in [details.startDate, details.dueDate].compactMap({ $0 }) where !value.isFinite {
      throw RuntimeError("[Invalid] A reminder's dates must be real dates.")
    }
    let clear = Set(details.clear ?? [])
    let allDay = details.allDay ?? isAllDay(reminder)
    let currentStart = clear.contains(.startdate) ? nil : resolve(reminder.startDateComponents)
    let currentDue = clear.contains(.duedate) ? nil : resolve(reminder.dueDateComponents)
    let start = details.startDate.map(date) ?? currentStart
    let due = details.dueDate.map(date) ?? currentDue
    if let start, let due, start > due {
      throw RuntimeError("[Invalid] The reminder starts after it's due.")
    }

    if let list { reminder.calendar = list }
    if let title = details.title { reminder.title = title }
    if clear.contains(.notes) { reminder.notes = nil }
    if let notes = details.notes { reminder.notes = notes.isEmpty ? nil : notes }
    if clear.contains(.url) || details.url?.isEmpty == true { reminder.url = nil }
    if let url { reminder.url = url }
    // Date components, as the Reminders app stores them: days alone when
    // all-day. Untouched dates keep their components, time zone included.
    if details.startDate != nil || clear.contains(.startdate) || details.allDay != nil {
      reminder.startDateComponents = start.map { components($0, allDay: allDay) }
    }
    if details.dueDate != nil || clear.contains(.duedate) || details.allDay != nil {
      reminder.dueDateComponents = due.map { components($0, allDay: allDay) }
    }
    if let completed = details.completed { reminder.isCompleted = completed }
    if let priority = details.priority { reminder.priority = Self.priority(priority) }
    if let alarms = details.alarms {
      reminder.alarms = alarms.compactMap { alarm in
        if let absolute = alarm.absoluteDate { return EKAlarm(absoluteDate: date(absolute)) }
        if let offset = alarm.relativeOffset { return EKAlarm(relativeOffset: offset * 60) }
        return nil
      }
    }
  }

  private static func isAllDay(_ reminder: EKReminder) -> Bool {
    guard let components = reminder.dueDateComponents ?? reminder.startDateComponents else { return false }
    return components.hour == nil
  }

  private static func components(_ date: Date, allDay: Bool) -> DateComponents {
    Foundation.Calendar.current.dateComponents(
      allDay ? [.year, .month, .day] : [.year, .month, .day, .hour, .minute, .second], from: date)
  }

  /// A due or start date. EventKit's components often carry no calendar, so resolve them in the current one.
  private static func resolve(_ components: DateComponents?) -> Date? {
    components.flatMap { ($0.calendar ?? Foundation.Calendar.current).date(from: $0) }
  }

  /// EventKit's own errors, with the ones that have a typed error mapped to it.
  private static func mapping(_ body: () throws -> Void) throws {
    do {
      try body()
    } catch let error as EKError {
      switch error.code {
      case .calendarReadOnly, .calendarIsImmutable, .sourceDoesNotAllowReminders:
        throw RuntimeError("[ReadOnly] \(error.localizedDescription)")
      case .noCalendar, .calendarDoesNotAllowReminders:
        throw RuntimeError("[ListNotFound] \(error.localizedDescription)")
      default:
        throw RuntimeError("[Failed] \(error.localizedDescription)")
      }
    } catch {
      throw RuntimeError("[Failed] \(error.localizedDescription)")
    }
  }

  // MARK: Changes

  func addChangeListener(listener: any Callback<(), Void>) throws -> RemindersListenerSubscription {
    let id = UUID()
    lock.withLock { listeners[id] = listener }
    return RemindersListenerSubscription(remove: .native { [weak self] in
      guard let self else { return }
      _ = self.lock.withLock { self.listeners.removeValue(forKey: id) }
    })
  }

  private func reportChange() {
    // Call outside the lock: a listener may remove itself.
    let current = lock.withLock { Array(listeners.values) }
    for listener in current { listener.callAndForget() }
  }

  // MARK: Conversion

  private static func date(_ milliseconds: Double) -> Date {
    Date(timeIntervalSince1970: milliseconds / 1000)
  }

  private static func milliseconds(_ date: Date) -> Double {
    date.timeIntervalSince1970 * 1000
  }

  /// EventKit's 1–9, where 1–4 are high, 5 medium and 6–9 low; the Reminders app writes 1, 5 and 9.
  private static func priority(_ value: Int) -> ReminderPriority {
    switch value {
    case 1...4: .high
    case 5: .medium
    case 6...9: .low
    default: ReminderPriority.none
    }
  }

  private static func priority(_ priority: ReminderPriority) -> Int {
    switch priority {
    case .high: 1
    case .medium: 5
    case .low: 9
    case .none: 0
    }
  }

  private static func native(_ list: EKCalendar, defaultId: String?) -> NativeReminderList {
    NativeReminderList(
      id: list.calendarIdentifier,
      title: list.title,
      color: hex(list.cgColor),
      sourceName: list.source?.title ?? "",
      sourceType: sourceType(list.source?.sourceType),
      allowsModifications: list.allowsContentModifications,
      isDefault: list.calendarIdentifier == defaultId)
  }

  private static func native(_ reminder: EKReminder) -> NativeReminder {
    NativeReminder(
      id: reminder.calendarItemIdentifier,
      listId: reminder.calendar?.calendarIdentifier ?? "",
      title: reminder.title ?? "",
      notes: reminder.notes?.isEmpty == false ? reminder.notes : nil,
      url: reminder.url?.absoluteString,
      startDate: resolve(reminder.startDateComponents).map(milliseconds),
      dueDate: resolve(reminder.dueDateComponents).map(milliseconds),
      allDay: isAllDay(reminder),
      completed: reminder.isCompleted,
      completionDate: reminder.completionDate.map(milliseconds),
      priority: priority(reminder.priority),
      // Location alarms have neither; they're left out.
      alarms: (reminder.alarms ?? []).compactMap { alarm in
        if let absolute = alarm.absoluteDate { return ReminderAlarm(relativeOffset: nil, absoluteDate: milliseconds(absolute)) }
        if alarm.structuredLocation != nil { return nil }
        return ReminderAlarm(relativeOffset: alarm.relativeOffset / 60, absoluteDate: nil)
      },
      creationDate: reminder.creationDate.map(milliseconds),
      lastModifiedDate: reminder.lastModifiedDate.map(milliseconds))
  }

  private static func sourceType(_ type: EKSourceType?) -> String {
    switch type {
    case .local: "local"
    case .exchange: "exchange"
    case .calDAV: "caldav"
    default: "other"
    }
  }

  private static func hex(_ color: CGColor?) -> String {
    guard let color else { return "#000000" }
    var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0, alpha: CGFloat = 0
    UIColor(cgColor: color).getRed(&red, green: &green, blue: &blue, alpha: &alpha)
    let byte = { (value: CGFloat) in Int((min(max(value, 0), 1) * 255).rounded()) }
    return String(format: "#%02X%02X%02X", byte(red), byte(green), byte(blue))
  }

  private static func color(fromHex hex: String) throws -> CGColor {
    let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
    guard digits.count == 6, let value = UInt32(digits, radix: 16) else {
      throw RuntimeError("[Invalid] \"\(hex)\" isn't a #RRGGBB color.")
    }
    return UIColor(
      red: CGFloat((value >> 16) & 0xFF) / 255, green: CGFloat((value >> 8) & 0xFF) / 255,
      blue: CGFloat(value & 0xFF) / 255, alpha: 1
    ).cgColor
  }
}
