internal import Foundation
internal import NitroModules
internal import NitroUIRenderer
internal import SwiftDraw
internal import UIKit

/// An SVG document drawn as vectors. Markup parses on the main thread as
/// it's set (it's an icon or a small chart); a URI is read and parsed off it.
final class HybridSvgView: HybridSvgViewSpec {
  typealias AllowedChildrenType = Never

  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []
  private let canvas = SvgCanvasView(frame: .zero)
  var view: SvgCanvasView { canvas }

  // Each source change bumps it, so a slow load of an old URI is dropped.
  private var generation = 0
  private var task: URLSessionDataTask?

  var xml: String? {
    didSet { if xml != oldValue { reload() } }
  }

  var uri: String? {
    didSet { if uri != oldValue { reload() } }
  }

  var tintColor: Double? {
    didSet {
      canvas.tint = tintColor.flatMap { UInt32(exactly: $0) }.map { UIColor(rgba: $0) }
    }
  }

  var contentFit: SvgContentFit = .contain {
    didSet { canvas.fit = contentFit }
  }

  var onLoad: (any Callback<(SvgSize), Void>)?
  var onError: (any Callback<(SvgError), Void>)?

  deinit {
    task?.cancel()
  }

  private func reload() {
    generation += 1
    let current = generation
    task?.cancel()
    task = nil
    canvas.svg = nil
    if let xml {
      return finish(SvgSource.parse(Data(xml.utf8)), generation: current)
    }
    guard let uri else { return }
    task = SvgSource.load(uri) { [weak self] result in
      self?.finish(result, generation: current)
    }
  }

  private func finish(_ result: Result<SVG, SvgSource.Failure>, generation current: Int) {
    guard current == generation else { return }
    task = nil
    // Events go out after this prop update returns, never inside it.
    switch result {
    case .success(let svg):
      canvas.svg = svg
      let size = SvgSize(width: svg.size.width, height: svg.size.height)
      DispatchQueue.main.async { [weak self] in
        guard let self, current == self.generation else { return }
        self.onLoad?(size)
      }
    case .failure(let failure):
      let error = failure.error
      DispatchQueue.main.async { [weak self] in
        guard let self, current == self.generation else { return }
        self.onError?(error)
      }
    }
  }
}
