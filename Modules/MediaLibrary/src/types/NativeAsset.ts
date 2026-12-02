import type { MediaType } from './MediaType'

/** A photo or video in the library, as Expo's `Asset`. */
export interface NativeAsset {
  /** The `PHAsset` local identifier on iOS, the MediaStore row id on Android. */
  id: string
  filename: string
  /** `ph://<id>` on iOS, a `content://` URI on Android. */
  uri: string
  mediaType: MediaType
  /** In pixels. */
  width: number
  height: number
  /** Milliseconds since the epoch. */
  creationTime: number
  /** Milliseconds since the epoch. */
  modificationTime: number
  /** In seconds; 0 for a photo. */
  duration: number
}
