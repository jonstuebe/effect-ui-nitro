import { Android, iOS, type HybridObject } from 'nitro-core'
import type { ImpactFeedbackStyle } from './types/ImpactFeedbackStyle'
import type { NotificationFeedbackType } from './types/NotificationFeedbackType'

export * from '#nitro/Haptics'

/**
 * Haptic feedback: the UIKit feedback generators on iOS, `Vibrator`
 * waveforms on Android. nitro-ui 0.3.0 has none. Modelled on `expo-haptics`.
 *
 * Every method returns once the feedback is sent. A device without haptics
 * (a simulator, an emulator, a phone in low power mode) does nothing.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridHaptics' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridHaptics' } })
export declare class Haptics extends HybridObject {
  public constructor()

  /** A collision between UI elements, of the given mass. */
  impact(style: ImpactFeedbackStyle): void
  /** A task finished with the given outcome. */
  notification(type: NotificationFeedbackType): void
  /** The selection changed, as when a picker moves to the next value. */
  selection(): void
}
