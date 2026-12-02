import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'
import type {
  CameraFacing,
  CameraFlashMode,
  CameraMountError,
  CapturedPicture,
  TakePictureOptions,
} from './types/CameraTypes'

export * from '#nitro/CameraView'

/**
 * A live camera preview that takes pictures: AVFoundation on iOS, CameraX on
 * Android. nitro-ui 0.3.0 has no camera. Modelled on Expo's `CameraView`.
 *
 * The camera runs while the view is in a window. It never asks for
 * permission: request `camera` with the Permissions module first, or the
 * view reports a `permission` error.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridCameraView' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridCameraView' } })
export declare class CameraView extends View {
  public constructor()
  facing: CameraFacing
  flash: CameraFlashMode
  /** From 0 (no zoom) to 1 (the camera's maximum). */
  zoom: number
  /** Called each time the preview starts showing frames. */
  onReady: (() => void) | undefined
  /** Called when the camera can't start, or stops on an error. */
  onError: ((error: CameraMountError) => void) | undefined
  /** Takes a picture with the current flash and zoom. Rejects when the camera isn't running or showing frames, or the capture doesn't finish in time. */
  takePicture(options: TakePictureOptions): Promise<CapturedPicture>
}
