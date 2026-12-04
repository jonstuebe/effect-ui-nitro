internal import Foundation
internal import NitroModules
internal import ObjectiveC
internal import UIKit

/// The status bar, view-controller based: `UIViewControllerBasedStatusBarAppearance`
/// is YES (the default, and the only mode the iOS 27 SDK keeps; it makes the
/// app-level `UIApplication.setStatusBarStyle` a no-op).
///
/// UIKit asks one controller for the style: the window's root, or a presented
/// controller that captures the status bar (a full-screen modal), following
/// `childForStatusBarStyle`. Those are nitro-ui's controllers (its root
/// controller and the navigators' UINavigationControllers), which we can't
/// subclass, so `StatusBarHooks` makes the getters answer the app's appearance
/// while one is set.
///
/// `prefersStatusBarHidden` needs a per-class override: UIKit only calls it when
/// `+[UIViewController doesOverrideViewControllerMethod:]` finds the class's IMP
/// differs from UIViewController's, and otherwise uses its default visibility.
/// Hooking UIViewController's own IMP therefore never hides the bar.
///
/// Like the rest of the app's UIKit code, calls arrive on the main thread.
final class HybridStatusBar: HybridStatusBarSpec {
  override init() throws {
    try super.init()
    // A JS reload starts a new app; it begins with the platform's status bar.
    if StatusBarHooks.current != nil {
      StatusBarHooks.current = nil
      StatusBarHooks.refresh(animation: .none)
    }
  }

  func apply(content: StatusBarContent, hidden: Bool, animation: StatusBarAnimation) throws {
    StatusBarHooks.install()
    StatusBarHooks.current = StatusBarHooks.Appearance(
      style: content == .light ? .lightContent : .darkContent,
      hidden: hidden
    )
    StatusBarHooks.refresh(animation: animation.uiAnimation)
  }

  func reset(animation: StatusBarAnimation) throws {
    StatusBarHooks.current = nil
    StatusBarHooks.refresh(animation: animation.uiAnimation)
  }
}

private extension StatusBarAnimation {
  var uiAnimation: UIStatusBarAnimation {
    switch self {
    case .none: return .none
    case .fade: return .fade
    case .slide: return .slide
    }
  }
}

enum StatusBarHooks {
  struct Appearance {
    let style: UIStatusBarStyle
    let hidden: Bool
  }

  /// The app's appearance, or nil for UIKit's own answers.
  static var current: Appearance?
  /// The transition of the latest change, which UIKit reads while it animates it.
  private static var animation: UIStatusBarAnimation = .none
  private static var installed = false

  private typealias IntGetter = @convention(c) (AnyObject, Selector) -> Int
  private typealias BoolGetter = @convention(c) (AnyObject, Selector) -> Bool

  /// Asks UIKit to read the status bar again, from every window's controllers.
  static func refresh(animation: UIStatusBarAnimation) {
    self.animation = animation
    var roots: [UIViewController] = []
    var all: [UIViewController] = []
    for scene in UIApplication.shared.connectedScenes {
      guard let scene = scene as? UIWindowScene else { continue }
      for window in scene.windows {
        var controller = window.rootViewController
        while let next = controller {
          roots.append(next)
          controller = next.presentedViewController
        }
      }
    }
    func collect(_ controller: UIViewController) {
      all.append(controller)
      controller.children.forEach(collect)
    }
    roots.forEach(collect)
    if installed {
      for controller in all { hookHidden(type(of: controller)) }
    }
    updateHiddenHooks()
    let controllers = roots
    let update = { for controller in controllers { controller.setNeedsStatusBarAppearanceUpdate() } }
    if animation == .none {
      update()
    } else {
      // The same duration UIKit uses for the navigation bar.
      UIView.animate(withDuration: UINavigationController.hideShowBarDuration, animations: update)
    }
  }

  static func install() {
    guard !installed else { return }
    installed = true
    // UIViewController first: a container that only inherits a getter then keeps the hooked one.
    let classes: [AnyClass] = [UIViewController.self, UINavigationController.self, UITabBarController.self, UISplitViewController.self]
    for cls in classes {
      hookInt(cls, #selector(getter: UIViewController.preferredStatusBarStyle)) { current?.style.rawValue }
      hookInt(cls, #selector(getter: UIViewController.preferredStatusBarUpdateAnimation)) { animation.rawValue }
    }
  }

  /// Replaces `selector` on `cls` when `cls` defines it itself, falling back to
  /// the original whenever `answer` gives nil.
  private static func hookInt(_ cls: AnyClass, _ selector: Selector, answer: @escaping () -> Int?) {
    guard let method = ownMethod(cls, selector) else { return }
    let original = unsafeBitCast(method_getImplementation(method), to: IntGetter.self)
    let block: @convention(block) (AnyObject) -> Int = { controller in
      answer() ?? original(controller, selector)
    }
    method_setImplementation(method, imp_implementationWithBlock(block))
  }

  private static let hiddenSelector = #selector(getter: UIViewController.prefersStatusBarHidden)
  /// UIViewController's own getter, which is never replaced (see the type's doc).
  private static let baseHiddenIMP = class_getMethodImplementation(UIViewController.self, hiddenSelector)
  /// Answers the app's `hidden`; installed on classes that inherited UIViewController's getter.
  private static let addedHiddenIMP: IMP = {
    let block: @convention(block) (AnyObject) -> Bool = { _ in current?.hidden ?? false }
    return imp_implementationWithBlock(block)
  }()
  /// Getters added to classes that didn't override them, switched between
  /// `addedHiddenIMP` (appearance set) and `baseHiddenIMP` (UIKit's default visibility).
  private static var addedHiddenMethods: [ObjectIdentifier: Method] = [:]
  private static var hookedHiddenClasses: Set<ObjectIdentifier> = []

  /// Makes `cls` (a controller UIKit may ask) answer the app's `hidden`.
  private static func hookHidden(_ cls: AnyClass) {
    guard cls !== UIViewController.self, hookedHiddenClasses.insert(ObjectIdentifier(cls)).inserted else { return }
    // A class (or an ancestor below UIViewController) with its own getter: wrap that one.
    var owner: AnyClass? = cls
    while let candidate = owner, candidate !== UIViewController.self {
      if let method = ownMethod(candidate, hiddenSelector) {
        // An ancestor hooked earlier already answers for this class.
        guard candidate === cls || hookedHiddenClasses.insert(ObjectIdentifier(candidate)).inserted else { return }
        let original = unsafeBitCast(method_getImplementation(method), to: BoolGetter.self)
        let block: @convention(block) (AnyObject) -> Bool = { controller in
          current?.hidden ?? original(controller, hiddenSelector)
        }
        method_setImplementation(method, imp_implementationWithBlock(block))
        return
      }
      owner = class_getSuperclass(candidate)
    }
    // Inherited from UIViewController: add an override UIKit will see.
    guard let base = baseHiddenIMP, let baseMethod = class_getInstanceMethod(UIViewController.self, hiddenSelector),
      class_addMethod(cls, hiddenSelector, base, method_getTypeEncoding(baseMethod)),
      let method = class_getInstanceMethod(cls, hiddenSelector)
    else { return }
    addedHiddenMethods[ObjectIdentifier(cls)] = method
  }

  private static func updateHiddenHooks() {
    guard let base = baseHiddenIMP else { return }
    let imp = current == nil ? base : addedHiddenIMP
    for method in addedHiddenMethods.values where method_getImplementation(method) != imp {
      method_setImplementation(method, imp)
    }
  }

  /// The method only when `cls` overrides it; an inherited one is hooked on its superclass.
  private static func ownMethod(_ cls: AnyClass, _ selector: Selector) -> Method? {
    guard let method = class_getInstanceMethod(cls, selector) else { return nil }
    if let superclass = class_getSuperclass(cls), let inherited = class_getInstanceMethod(superclass, selector),
      method_getImplementation(inherited) == method_getImplementation(method)
    {
      return nil
    }
    return method
  }
}
