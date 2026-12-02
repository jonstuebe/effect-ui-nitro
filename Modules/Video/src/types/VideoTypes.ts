/**
 * How the picture fills the view, as Expo's `contentFit`:
 * - `contain`: the whole picture, letterboxed.
 * - `cover`: fills the view, cropping the picture's edges.
 * - `fill`: fills the view, stretching the picture.
 */
export type VideoContentFit = 'contain' | 'cover' | 'fill'

/**
 * What the player is doing, as Expo's `VideoPlayerStatus` without `error`,
 * which comes through `onError` instead:
 * - `idle`: no source, or the view isn't in a window.
 * - `loading`: opening the source, or buffering.
 * - `readyToPlay`: it can play from the current time.
 */
export type VideoStatus = 'idle' | 'loading' | 'readyToPlay'

/** Where playback is, in seconds. */
export interface VideoTimeUpdate {
  currentTime: number
  /** 0 until the source has loaded, and for live streams. */
  duration: number
  /** The end of the buffered range ahead of `currentTime`. */
  bufferedPosition: number
}
