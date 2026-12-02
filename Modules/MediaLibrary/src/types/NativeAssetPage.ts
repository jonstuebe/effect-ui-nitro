import type { NativeAsset } from './NativeAsset'

/** One page of assets, newest first, as Expo's `PagedInfo`. */
export interface NativeAssetPage {
  assets: NativeAsset[]
  /** Pass as `after` for the next page. */
  endCursor: string
  hasNextPage: boolean
  /** Every asset matching the query, across all pages. */
  totalCount: number
}
