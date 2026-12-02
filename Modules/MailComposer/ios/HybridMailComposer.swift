internal import Foundation
internal import MessageUI
internal import NitroModules
internal import UIKit
internal import UniformTypeIdentifiers

/// The system mail composer, `MFMailComposeViewController`, after
/// expo-mail-composer. Like the rest of the app's UIKit code, its methods
/// run on the main thread, where the host calls them.
///
/// The composer only works with a Mail account set up, which the simulator
/// never has. Without one, `compose` opens a `mailto:` URL instead, as Expo
/// used to, and resolves `undetermined`: the app can't see what happens next.
final class HybridMailComposer: HybridMailComposerSpec {
  /// The open composer. One at a time: UIKit can't present a second over a
  /// controller that's already presenting one.
  private var session: Session?

  func isAvailable() throws -> Bool {
    MFMailComposeViewController.canSendMail()
  }

  func compose(options: MailOptions) throws -> any Promise<MailResult> {
    guard session == nil else { throw RuntimeError("[AlreadyComposing] A mail composer is already open.") }
    // Read the files first, so a bad one fails before anything opens.
    let attachments = try (options.attachments ?? []).map(Self.attachment)
    guard MFMailComposeViewController.canSendMail() else {
      return try openMailto(options, attachmentCount: attachments.count)
    }
    guard let presenter = Self.frontmostController() else {
      throw RuntimeError("[Failed] There's no screen to show the mail composer over.")
    }

    let composer = MFMailComposeViewController()
    composer.setToRecipients(options.recipients)
    composer.setCcRecipients(options.ccRecipients)
    composer.setBccRecipients(options.bccRecipients)
    if let subject = options.subject { composer.setSubject(subject) }
    if let body = options.body { composer.setMessageBody(body, isHTML: options.isHtml ?? false) }
    for attachment in attachments {
      composer.addAttachmentData(attachment.data, mimeType: attachment.mimeType, fileName: attachment.fileName)
    }

    let promise = Promise___MailComposer__MailResult.pending()
    let session = Session(promise: promise) { [weak self] in self?.session = nil }
    self.session = session
    composer.mailComposeDelegate = session
    presenter.present(composer, animated: true)
    // Set after presenting: the controller is only created then. Catches a
    // swipe down the composer doesn't report through its own delegate.
    composer.presentationController?.delegate = session
    return promise
  }

  /// The fallback without a Mail account: hand a `mailto:` URL to whichever
  /// app takes it. It can't carry attachments, so those fail instead.
  private func openMailto(_ options: MailOptions, attachmentCount: Int) throws -> any Promise<MailResult> {
    guard attachmentCount == 0 else {
      throw RuntimeError(
        "[NotAvailable] No Mail account is set up, and a mailto: link can't carry attachments.")
    }
    guard let url = Self.mailtoURL(options) else {
      throw RuntimeError("[Failed] Couldn't build a mailto: link from the mail's fields.")
    }
    let promise = Promise___MailComposer__MailResult.pending()
    UIApplication.shared.open(url) { opened in
      if opened {
        promise.resolve(result: MailResult(status: .undetermined))
      } else {
        promise.reject(error: RuntimeError(
          "[NotAvailable] No Mail account is set up, and no app opens mailto: links."))
      }
    }
    return promise
  }

  private static func mailtoURL(_ options: MailOptions) -> URL? {
    // Stricter than URLComponents, which leaves `&`, `+` and `,` alone in values.
    let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~@")
    let encode = { (value: String) in value.addingPercentEncoding(withAllowedCharacters: allowed) ?? "" }
    let addresses = { (list: [String]?) in (list ?? []).map(encode).joined(separator: ",") }
    var body = options.body
    if options.isHtml == true, let html = body {
      body = plainText(fromHTML: html)
    }
    let query = [
      ("cc", addresses(options.ccRecipients)),
      ("bcc", addresses(options.bccRecipients)),
      ("subject", options.subject.map(encode) ?? ""),
      ("body", body.map(encode) ?? ""),
    ].filter { !$0.1.isEmpty }.map { "\($0.0)=\($0.1)" }.joined(separator: "&")
    return URL(string: "mailto:\(addresses(options.recipients))\(query.isEmpty ? "" : "?\(query)")")
  }

  /// A `mailto:` body is plain text, so the HTML's text without its tags.
  private static func plainText(fromHTML html: String) -> String {
    guard let data = html.data(using: .utf8),
      let text = try? NSAttributedString(
        data: data,
        options: [.documentType: NSAttributedString.DocumentType.html, .characterEncoding: String.Encoding.utf8.rawValue],
        documentAttributes: nil)
    else { return html }
    return text.string
  }

  private struct Attachment {
    let data: Data
    let mimeType: String
    let fileName: String
  }

  private static func attachment(_ uri: String) throws -> Attachment {
    guard let url = URL(string: uri), url.isFileURL else {
      throw RuntimeError("[BadAttachment] \"\(uri)\" isn't a file:// URI.")
    }
    var isDirectory: ObjCBool = false
    guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory), !isDirectory.boolValue else {
      throw RuntimeError("[BadAttachment] There's no file at \(uri).")
    }
    guard let data = try? Data(contentsOf: url) else {
      throw RuntimeError("[BadAttachment] Couldn't read \(uri).")
    }
    let mimeType = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
    return Attachment(data: data, mimeType: mimeType, fileName: url.lastPathComponent)
  }

  /// The controller on top: the key window's root, then whatever it presents
  /// (a modal sheet from the stack navigator, say), skipping any on its way
  /// out. The same walk as Modules/ShareSheet.
  private static func frontmostController() -> UIViewController? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let window = scenes.first(where: { $0.activationState == .foregroundActive })?.keyWindow
      ?? scenes.lazy.compactMap(\.keyWindow).first
    var controller = window?.rootViewController
    while let presented = controller?.presentedViewController, !presented.isBeingDismissed {
      controller = presented
    }
    return controller
  }
}

/// One open composer: its delegate, which settles the promise once.
private final class Session: NSObject, MFMailComposeViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
  private var promise: (any Promise<MailResult>)?
  private let onFinish: () -> Void

  init(promise: any Promise<MailResult>, onFinish: @escaping () -> Void) {
    self.promise = promise
    self.onFinish = onFinish
  }

  func mailComposeController(
    _ controller: MFMailComposeViewController, didFinishWith result: MFMailComposeResult, error: (any Error)?
  ) {
    // Settle once the composer is gone, so the next one can present.
    controller.dismiss(animated: true) {
      switch result {
      case .sent: self.finish(.success(.sent))
      case .saved: self.finish(.success(.saved))
      case .cancelled: self.finish(.success(.cancelled))
      case .failed: self.finish(.failure(RuntimeError("[Failed] \(error?.localizedDescription ?? "The mail couldn't be sent.")")))
      @unknown default: self.finish(.success(.undetermined))
      }
    }
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    finish(.success(.cancelled))
  }

  private func finish(_ result: Result<MailStatus, any Error>) {
    guard let promise else { return }
    self.promise = nil
    onFinish()
    switch result {
    case .success(let status): promise.resolve(result: MailResult(status: status))
    case .failure(let error): promise.reject(error: error)
    }
  }
}
