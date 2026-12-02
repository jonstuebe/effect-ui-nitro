/** Which camera the view shows: the one facing the person, or the one facing away. */
export type CameraFacing = 'front' | 'back'

/** The flash for the next picture. `auto` fires it in low light. */
export type CameraFlashMode = 'off' | 'on' | 'auto'

/**
 * Why the camera couldn't start:
 * - `unavailable`: the device has no camera facing that way (the iOS simulator has none at all).
 * - `permission`: the app isn't allowed to use the camera.
 * - `configuration`: the system refused the camera, or it failed while running.
 * - `timeout`: the camera opened but sent no frames in time (Android). It
 *   stays open, so `onReady` still follows if frames arrive late.
 */
export type CameraMountErrorCode = 'unavailable' | 'permission' | 'configuration' | 'timeout'

export interface CameraMountError {
  code: CameraMountErrorCode
  message: string
}

export interface TakePictureOptions {
  /** JPEG quality, from 0 (smallest) to 1 (best). */
  quality: number
}

/** A JPEG written to the app's cache directory. */
export interface CapturedPicture {
  /** A `file://` URI. */
  uri: string
  /** In pixels, as the picture displays (rotation applied). */
  width: number
  height: number
}
