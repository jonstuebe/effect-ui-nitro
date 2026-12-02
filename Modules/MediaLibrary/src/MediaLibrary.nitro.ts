import { Android, iOS, type HybridObject } from 'nitro-core'
import type { NativeAlbum } from './types/NativeAlbum'
import type { NativeAsset } from './types/NativeAsset'
import type { NativeAssetInfo } from './types/NativeAssetInfo'
import type { NativeAssetPage } from './types/NativeAssetPage'
import type { NativeAssetsOptions } from './types/NativeAssetsOptions'

export * from '#nitro/MediaLibrary'

/**
 * The device's photo library: the Photos framework on iOS, MediaStore on
 * Android. nitro-ui 0.3.0 has none. Modelled on expo-media-library.
 *
 * Rejections start with a code JavaScript can type: `[PermissionDenied]`
 * (ask with the Permissions module first), `[NotFound]` (no such file,
 * asset or album) or `[Failed]`.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridMediaLibrary' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridMediaLibrary' } })
export declare class MediaLibrary extends HybridObject {
  public constructor()

  /**
   * Adds a local image or video (a `file://` URI) to the library. Needs only
   * write access (`media-library-write-only`).
   */
  saveToLibrary(localUri: string): Promise<void>
  /**
   * Adds a local image or video to the library, and to `albumId` when
   * given, and resolves with the new asset. Needs full access on iOS, which
   * can only read back what it can see.
   */
  createAsset(localUri: string, albumId?: string): Promise<NativeAsset>
  /** One page of assets, newest first. */
  getAssets(options: NativeAssetsOptions): Promise<NativeAssetPage>
  /** An asset and a local file for it. Downloads it from iCloud on iOS when needed. */
  getAssetInfo(assetId: string): Promise<NativeAssetInfo>
  /**
   * A JPEG of the asset (a video's first frame) about `width` by `height`
   * pixels, its aspect ratio kept, for an image view.
   */
  loadThumbnail(assetId: string, width: number, height: number): Promise<ArrayBuffer>
  /** The albums with photos or videos: the person's own on iOS, every folder with media on Android. */
  getAlbums(): Promise<NativeAlbum[]>
  /**
   * Makes an album. On Android an album is a folder of media, so it needs
   * `assetId`, which is copied into it; iOS makes it empty without one.
   */
  createAlbum(title: string, assetId?: string): Promise<NativeAlbum>
  /** Puts assets in an album: a reference on iOS, a copy on Android. */
  addAssetsToAlbum(assetIds: string[], albumId: string): Promise<void>
}
