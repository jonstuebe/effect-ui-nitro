import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'
import type { VideoContentFit, VideoStatus, VideoTimeUpdate } from './types/VideoTypes'

export * from '#nitro/VideoView'

/**
 * A video player: AVPlayer in an AVPlayerViewController's view on iOS,
 * Media3 ExoPlayer in a `PlayerView` on Android. nitro-ui 0.3.0 has no
 * video. Modelled on Expo's `VideoView` and `VideoPlayer`, with the player
 * owned by the view.
 *
 * The player exists while the view is in a window. Leaving the window
 * releases it; coming back opens the source again at the same time.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridVideoView' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridVideoView' } })
export declare class VideoView extends View {
  public constructor()
  /** An `https://` or `file://` URL of an MP4 or HLS stream. `undefined` shows nothing. */
  source: string | undefined
  /** Whether it should play. Playing again after the end starts over. */
  playing: boolean
  muted: boolean
  /** Starts over at the end, after `onPlayToEnd`. */
  loop: boolean
  /** The platform's play, pause and scrubbing controls. */
  nativeControls: boolean
  contentFit: VideoContentFit
  /** Seconds between `onTimeUpdate` calls while playing; 0 turns them off. */
  timeUpdateInterval: number
  onStatusChange: ((status: VideoStatus) => void) | undefined
  /** The source couldn't load or play. The player stays stopped until the source changes. */
  onError: ((message: string) => void) | undefined
  /** It started or stopped playing, by the `playing` prop, the native controls, the end or an error. */
  onPlayingChange: ((isPlaying: boolean) => void) | undefined
  /** At the interval while playing, and once after loading and after each seek. */
  onTimeUpdate: ((update: VideoTimeUpdate) => void) | undefined
  /** Playback reached the end. */
  onPlayToEnd: (() => void) | undefined
  /**
   * Seeks to `seconds`, clamped to the video, and resolves with the time
   * reached. Rejects when the video hasn't loaded, or another seek or
   * source replaces this one.
   */
  seekTo(seconds: number): Promise<number>
}
