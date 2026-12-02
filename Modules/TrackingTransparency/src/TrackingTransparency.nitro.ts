import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/TrackingTransparency'

/**
 * Where tracking permission stands, as Expo's `PermissionStatus` without
 * `limited`. iOS's `restricted` (parental controls, a managed device) is
 * `denied`.
 */
export type TrackingStatus = 'undetermined' | 'granted' | 'denied'

/**
 * Tracking permission, as {@linkcode TrackingTransparency.getPermission}
 * reports it. JavaScript adds `granted` to make Expo's `PermissionResponse`.
 */
export interface NativeTrackingResponse {
  status: TrackingStatus
  /**
   * False once the app can't change the answer: a denial or restriction on
   * iOS, an ad-personalization opt-out on Android. The person changes it in
   * Settings.
   */
  canAskAgain: boolean
}

/**
 * App Tracking Transparency: `ATTrackingManager` and the advertising
 * identifier from `ASIdentifierManager` on iOS. Android has no tracking
 * prompt; it reads the Google advertising ID and its ad-personalization
 * opt-out from Google Play services. nitro-ui 0.3.0 has none of this.
 * Modelled on expo-tracking-transparency.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridTrackingTransparency' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridTrackingTransparency' } })
export declare class TrackingTransparency extends HybridObject {
  public constructor()

  /** Whether the platform has a tracking prompt: true on iOS, false on Android. */
  readonly hasPrompt: boolean

  /** Tracking permission's current state, without prompting. */
  getPermission(): Promise<NativeTrackingResponse>
  /**
   * On iOS, shows the tracking prompt while the state is undetermined, once
   * the app is active, and resolves with the state after the person answers.
   * On Android, the same as `getPermission`. Rejects when another request is
   * open, or on iOS when Info.plist has no `NSUserTrackingUsageDescription`.
   */
  requestPermission(): Promise<NativeTrackingResponse>
  /**
   * The advertising identifier: the IDFA on iOS, the Google advertising ID on
   * Android. All zeros when tracking isn't granted (iOS) or the person opted
   * out or deleted the ID (Android 12+). Rejects on Android without Google
   * Play services.
   */
  getAdvertisingId(): Promise<string>
}
