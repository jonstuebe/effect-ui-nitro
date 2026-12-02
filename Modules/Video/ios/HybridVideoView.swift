internal import AVFoundation
internal import AVKit
internal import Foundation
internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

/// A video player. The player exists while the view is in a window, so it
/// stops when its screen is covered or closed and is released on unmount.
final class HybridVideoView: HybridVideoViewSpec {
  typealias AllowedChildrenType = Never

  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []
  private let container = VideoContainerView(frame: .zero)
  var view: VideoContainerView { container }

  private let playback = VideoPlayback()

  var source: String? {
    get { playback.source }
    set { playback.source = newValue }
  }

  var playing: Bool {
    get { playback.playing }
    set { playback.playing = newValue }
  }

  var muted: Bool {
    get { playback.muted }
    set { playback.muted = newValue }
  }

  var loop: Bool {
    get { playback.loop }
    set { playback.loop = newValue }
  }

  var nativeControls: Bool {
    get { container.controller.showsPlaybackControls }
    set { container.controller.showsPlaybackControls = newValue }
  }

  var contentFit: VideoContentFit = .contain {
    didSet {
      container.controller.videoGravity =
        switch contentFit {
        case .contain: .resizeAspect
        case .cover: .resizeAspectFill
        case .fill: .resize
        }
    }
  }

  var timeUpdateInterval: Double {
    get { playback.timeUpdateInterval }
    set { playback.timeUpdateInterval = newValue }
  }

  var onStatusChange: (any Callback<(VideoStatus), Void>)?
  var onError: (any Callback<(String), Void>)?
  var onPlayingChange: (any Callback<(Bool), Void>)?
  var onTimeUpdate: (any Callback<(VideoTimeUpdate), Void>)?
  var onPlayToEnd: (any Callback<(), Void>)?

  override init() throws {
    try super.init()
    playback.onStatusChange = { [weak self] status in self?.onStatusChange?(status) }
    playback.onError = { [weak self] message in self?.onError?(message) }
    playback.onPlayingChange = { [weak self] isPlaying in self?.onPlayingChange?(isPlaying) }
    playback.onTimeUpdate = { [weak self] update in self?.onTimeUpdate?(update) }
    playback.onPlayToEnd = { [weak self] in self?.onPlayToEnd?() }
    playback.onPlayerChange = { [weak self] player in self?.container.controller.player = player }
    container.onWindowChange = { [weak self] inWindow in
      guard let self else { return }
      if inWindow { return self.playback.start() }
      // Moving between superviews passes through no window; release only if it stays out.
      DispatchQueue.main.async { [weak self] in
        guard let self, self.container.window == nil else { return }
        self.playback.stop()
      }
    }
  }

  deinit {
    let playback = playback
    DispatchQueue.main.async { playback.stop() }
  }

  func seekTo(seconds: Double) throws -> any Promise<Double> {
    let promise = Promise_double.pending()
    playback.seek(to: seconds) { result in
      switch result {
      case .success(let time): promise.resolve(result: time)
      case .failure(let error): promise.reject(error: error)
      }
    }
    return promise
  }
}
