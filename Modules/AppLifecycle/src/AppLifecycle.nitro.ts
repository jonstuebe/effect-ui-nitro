import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/AppLifecycle'

/**
 * Lists the app and scene delegate subscribers that `scripts/nitro-hooks.ts`
 * generated, so a demo or a test can check which modules hook the app's
 * lifecycle. Nitrogen also needs one HybridObject to generate this module.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridAppLifecycle' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridAppLifecycle' } })
export declare class AppLifecycle extends HybridObject {
  public constructor()
  /** Swift type names, in the order they are called. Empty on Android. */
  readonly appDelegateSubscribers: string[]
  /** Swift type names, in the order they are called. Empty on Android. */
  readonly sceneDelegateSubscribers: string[]
}
