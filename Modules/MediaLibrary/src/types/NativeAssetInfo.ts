import type { NativeAsset } from './NativeAsset'

/** An asset and a local file for it, as Expo's `AssetInfo`. */
export interface NativeAssetInfo {
  asset: NativeAsset
  /**
   * A `file://` URI of the asset's full-size file. On iOS, the system's
   * copy of the original; undefined when the asset is only in iCloud.
   */
  localUri?: string
}
