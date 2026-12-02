internal import Foundation
internal import MessageUI
internal import NitroModules
internal import UIKit
internal import UniformTypeIdentifiers

/// The system SMS composer, `MFMessageComposeViewController`, after
/// expo-sms. Like the rest of the app's UIKit code, calls run on the main
/// thread, where the host makes them.
final class HybridSMS: HybridSMSSpec {
  /// The open composer's delegate, which holds its promise. One composer at
  /// a time: UIKit can't present a second over one that's already presenting.
  private var pending: ComposeDelegate?

  func isAvailable() throws -> Bool {
    MFMessageComposeViewController.canSendText()
  }

  func sendSMS(addresses: [String], message: String, attachments: [SMSAttachment]) throws -> any Promise<SMSResponse> {
    let promise = Promise___SMS__SMSResponse.pending()
    guard pending == nil else {
      promise.resolve(result: Self.failure(.alreadycomposing, "A message composer is already open."))
      return promise
    }
    // Attachments first, so a bad one is reported even where texts can't be sent.
    var files: [File] = []
    for attachment in attachments {
      switch Self.read(attachment) {
      case .success(let file): files.append(file)
      case .failure(let failure):
        promise.resolve(result: failure.response)
        return promise
      }
    }
    // False on the simulator, which has no Messages app.
    guard MFMessageComposeViewController.canSendText() else {
      promise.resolve(result: Self.failure(.unavailable, "This device can't send text messages."))
      return promise
    }
    if !files.isEmpty, !MFMessageComposeViewController.canSendAttachments() {
      promise.resolve(result: Self.failure(.unavailable, "This device can't send attachments in a text message."))
      return promise
    }
    guard let presenter = Self.frontmostController() else {
      promise.resolve(result: Self.failure(.failed, "There's no screen to show the message composer over."))
      return promise
    }

    let composer = MFMessageComposeViewController()
    composer.recipients = addresses
    composer.body = message
    for file in files {
      // Messages refuses some types (an MMS-less carrier, an unknown UTI).
      guard composer.addAttachmentData(file.data, typeIdentifier: file.type, filename: file.name) else {
        promise.resolve(result: Self.failure(.badattachment, "Messages can't attach \(file.name).", uri: file.uri))
        return promise
      }
    }

    let delegate = ComposeDelegate { [weak self] response in
      self?.pending = nil
      promise.resolve(result: response)
    }
    pending = delegate
    composer.messageComposeDelegate = delegate
    presenter.present(composer, animated: true)
    return promise
  }

  /// An attachment's bytes, its type identifier and its name, or why it can't be read.
  private static func read(_ attachment: SMSAttachment) -> Result<File, AttachmentFailure> {
    let fail = { (reason: String) in
      Result<File, AttachmentFailure>.failure(AttachmentFailure(response: failure(.badattachment, reason, uri: attachment.uri)))
    }
    guard let url = URL(string: attachment.uri), url.isFileURL else {
      return fail("\(attachment.uri) isn't a file:// URI.")
    }
    guard let data = try? Data(contentsOf: url, options: .mappedIfSafe) else {
      return fail("Couldn't read \(url.lastPathComponent).")
    }
    // MFMessageComposeViewController wants a UTI, where Expo passed it the MIME type.
    let type = attachment.mimeType.flatMap { UTType(mimeType: $0) }
      ?? UTType(filenameExtension: url.pathExtension)
    guard let type else {
      return fail("Couldn't tell what kind of file \(url.lastPathComponent) is. Give its mimeType.")
    }
    return .success(File(uri: attachment.uri, data: data, type: type.identifier, name: attachment.filename ?? url.lastPathComponent))
  }

  private static func failure(_ error: SMSError, _ message: String, uri: String? = nil) -> SMSResponse {
    SMSResponse(outcome: nil, error: error, message: message, uri: uri)
  }

  /// The controller on top: the key window's root, then whatever it presents
  /// (a modal sheet from the stack navigator, say), skipping any on its way out.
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

/// An attachment, read.
private struct File {
  let uri: String
  let data: Data
  /// A UTI, which is what the composer takes.
  let type: String
  let name: String
}

/// A `badAttachment` response, as a `Result` failure.
private struct AttachmentFailure: Error {
  let response: SMSResponse
}

/// Maps the composer's result. The composer doesn't keep its delegate, so
/// `HybridSMS.pending` does until it closes.
private final class ComposeDelegate: NSObject, MFMessageComposeViewControllerDelegate {
  private let finish: (SMSResponse) -> Void

  init(finish: @escaping (SMSResponse) -> Void) {
    self.finish = finish
  }

  func messageComposeViewController(_ controller: MFMessageComposeViewController, didFinishWith result: MessageComposeResult) {
    let response: SMSResponse
    switch result {
    case .sent:
      response = SMSResponse(outcome: .sent, error: nil, message: nil, uri: nil)
    case .cancelled:
      response = SMSResponse(outcome: .cancelled, error: nil, message: nil, uri: nil)
    case .failed:
      response = SMSResponse(outcome: nil, error: .failed, message: "The message couldn't be sent.", uri: nil)
    @unknown default:
      response = SMSResponse(outcome: .unknown, error: nil, message: nil, uri: nil)
    }
    // Resolve once it's gone, so a composer opened in response can present.
    controller.dismiss(animated: true) { self.finish(response) }
  }
}
