import type { MediaType } from './MediaType'

/** Which assets {@linkcode MediaLibrary.getAssets} returns. */
export interface NativeAssetsOptions {
  /** Page size. */
  first: number
  /** The previous page's `endCursor`; the first page without it. */
  after?: string
  /** Only these kinds. */
  mediaTypes: MediaType[]
  /** Only assets in this album. */
  albumId?: string
}
