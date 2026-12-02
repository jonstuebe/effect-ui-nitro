internal import Foundation
internal import NitroModules
internal import ObjectiveC
internal import UIKit

/// Configures the UIKit view behind a nitro-ui `TextInput`: a `UITextField`
/// when single-line, a `UITextView` when multiline.
final class HybridTextInputTraits: HybridTextInputTraitsSpec {
  private var inputs: [Int: WeakView] = [:]

  func bind(token: String, id: Double) throws -> Bool {
    guard let view = Self.find(token: token) else { return false }
    inputs[Int(id)] = WeakView(view: view)
    return true
  }

  func unbind(id: Double) throws {
    if let view = inputs.removeValue(forKey: Int(id))?.view { Self.setObserver(nil, on: view) }
  }

  func apply(id: Double, options: TextInputTraitOptions) throws {
    guard let view = inputs[Int(id)]?.view else { return }
    let keyboardType = options.keyboardType.uiKit
    let returnKeyType = options.returnKeyType.uiKit
    let autocapitalization = options.autoCapitalize.uiKit
    let autocorrection: UITextAutocorrectionType = options.autoCorrect ? .default : .no
    var changed = false
    if let field = view as? UITextField {
      changed = field.keyboardType != keyboardType || field.returnKeyType != returnKeyType
        || field.autocapitalizationType != autocapitalization || field.autocorrectionType != autocorrection
        || field.isSecureTextEntry != options.secureTextEntry
      field.keyboardType = keyboardType
      field.returnKeyType = returnKeyType
      field.autocapitalizationType = autocapitalization
      field.autocorrectionType = autocorrection
      field.isSecureTextEntry = options.secureTextEntry
      field.textContentType = options.secureTextEntry ? .password : nil
    } else if let textView = view as? UITextView {
      changed = textView.keyboardType != keyboardType || textView.returnKeyType != returnKeyType
        || textView.autocapitalizationType != autocapitalization || textView.autocorrectionType != autocorrection
      textView.keyboardType = keyboardType
      textView.returnKeyType = returnKeyType
      textView.autocapitalizationType = autocapitalization
      textView.autocorrectionType = autocorrection
    }
    // A focused input shows the new keyboard only after a reload.
    if changed && view.isFirstResponder { view.reloadInputViews() }
  }

  func setOnEditingEvent(id: Double, listener: (any Callback<EditingEvent, Void>)?) throws {
    guard let view = inputs[Int(id)]?.view else { return }
    Self.setObserver(listener.map { EditingObserver(view: view, listener: $0) }, on: view)
  }

  private static func setObserver(_ observer: EditingObserver?, on view: UIView) {
    (objc_getAssociatedObject(view, &EditingObserver.key) as? EditingObserver)?.detach()
    objc_setAssociatedObject(view, &EditingObserver.key, observer, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
  }

  /// The text field whose placeholder is `token`, or the text view showing it
  /// in its placeholder label, in any window of the app.
  private static func find(token: String) -> UIView? {
    func search(_ view: UIView) -> UIView? {
      if let field = view as? UITextField, field.placeholder == token { return field }
      if let textView = view as? UITextView,
         textView.subviews.contains(where: { ($0 as? UILabel)?.text == token }) { return textView }
      for subview in view.subviews { if let found = search(subview) { return found } }
      return nil
    }
    for scene in UIApplication.shared.connectedScenes {
      guard let windowScene = scene as? UIWindowScene else { continue }
      for window in windowScene.windows { if let found = search(window) { return found } }
    }
    return nil
  }
}

private struct WeakView {
  weak var view: UIView?
}

/// Forwards begin, end and return-key editing events to one JS listener.
private final class EditingObserver: NSObject {
  static var key: UInt8 = 0

  private weak var view: UIView?
  private let listener: any Callback<EditingEvent, Void>
  private var tokens: [NSObjectProtocol] = []
  private static let actionIDs: [(UIControl.Event, UIAction.Identifier)] = [
    (.editingDidBegin, UIAction.Identifier("app.textinputtraits.focus")),
    (.editingDidEnd, UIAction.Identifier("app.textinputtraits.blur")),
    (.primaryActionTriggered, UIAction.Identifier("app.textinputtraits.submit")),
  ]

  init(view: UIView, listener: any Callback<EditingEvent, Void>) {
    self.view = view
    self.listener = listener
    super.init()
    if let field = view as? UITextField {
      let events: [EditingEvent] = [.focus, .blur, .submit]
      for ((controlEvent, id), event) in zip(Self.actionIDs, events) {
        field.addAction(UIAction(identifier: id) { [weak self] _ in self?.send(event) }, for: controlEvent)
      }
    } else if let textView = view as? UITextView {
      let center = NotificationCenter.default
      tokens.append(center.addObserver(forName: UITextView.textDidBeginEditingNotification, object: textView, queue: .main) { [weak self] _ in self?.send(.focus) })
      tokens.append(center.addObserver(forName: UITextView.textDidEndEditingNotification, object: textView, queue: .main) { [weak self] _ in self?.send(.blur) })
    }
  }

  func detach() {
    if let field = view as? UITextField {
      for (controlEvent, id) in Self.actionIDs { field.removeAction(identifiedBy: id, for: controlEvent) }
    }
    for token in tokens { NotificationCenter.default.removeObserver(token) }
    tokens.removeAll()
  }

  private func send(_ event: EditingEvent) {
    do {
      try listener.callSync(event)
    } catch {
      NSLog("TextInputTraits listener failed: \(error)")
    }
  }
}

private extension KeyboardType {
  var uiKit: UIKeyboardType {
    switch self {
    case .default: return .default
    case .asciiCapable: return .asciiCapable
    case .numbersAndPunctuation: return .numbersAndPunctuation
    case .url: return .URL
    case .numberPad: return .numberPad
    case .phonePad: return .phonePad
    case .emailAddress: return .emailAddress
    case .decimalPad: return .decimalPad
    case .webSearch: return .webSearch
    }
  }
}

private extension ReturnKeyType {
  var uiKit: UIReturnKeyType {
    switch self {
    case .default: return .default
    case .go: return .go
    case .join: return .join
    case .next: return .next
    case .route: return .route
    case .search: return .search
    case .send: return .send
    case .done: return .done
    case .continue: return .continue
    }
  }
}

private extension AutoCapitalize {
  var uiKit: UITextAutocapitalizationType {
    switch self {
    case .none: return .none
    case .words: return .words
    case .sentences: return .sentences
    case .characters: return .allCharacters
    }
  }
}
