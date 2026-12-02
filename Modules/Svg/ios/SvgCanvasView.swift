internal import SwiftDraw
internal import UIKit

/// Draws an SVG with Core Graphics in `draw(_:)`, so it is vectors at the
/// screen's scale whatever the view's size: UIKit redraws on every bounds
/// change (`.redraw`), never scaling a cached bitmap.
final class SvgCanvasView: UIView {
  var svg: SVG? {
    didSet { setNeedsDisplay() }
  }

  var tint: UIColor? {
    didSet { setNeedsDisplay() }
  }

  var fit: SvgContentFit = .contain {
    didSet { setNeedsDisplay() }
  }

  override init(frame: CGRect) {
    super.init(frame: frame)
    isOpaque = false
    contentMode = .redraw
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  override func draw(_ rect: CGRect) {
    guard let svg, let context = UIGraphicsGetCurrentContext() else { return }
    let target = Self.target(for: svg.size, in: bounds, fit: fit)
    guard target.width > 0, target.height > 0 else { return }
    context.saveGState()
    // `cover` overflows the view; the background and corners stay the view's.
    context.clip(to: bounds)
    if let tint {
      // Tint as a template image: the drawing's alpha, in one colour.
      context.beginTransparencyLayer(auxiliaryInfo: nil)
      context.draw(svg, in: target)
      context.setBlendMode(.sourceIn)
      context.setFillColor(tint.cgColor)
      context.fill(bounds)
      context.endTransparencyLayer()
    } else {
      context.draw(svg, in: target)
    }
    context.restoreGState()
  }

  /// Where a drawing of `size` goes in `bounds`, as `contentFit` says.
  static func target(for size: CGSize, in bounds: CGRect, fit: SvgContentFit) -> CGRect {
    guard size.width > 0, size.height > 0 else { return bounds }
    let scaleX = bounds.width / size.width
    let scaleY = bounds.height / size.height
    let scale: CGFloat
    switch fit {
    case .fill: return bounds
    case .contain: scale = min(scaleX, scaleY)
    case .cover: scale = max(scaleX, scaleY)
    }
    let width = size.width * scale
    let height = size.height * scale
    return CGRect(x: bounds.midX - width / 2, y: bounds.midY - height / 2, width: width, height: height)
  }
}
