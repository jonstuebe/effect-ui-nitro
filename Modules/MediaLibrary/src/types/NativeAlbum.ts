/** An album, as Expo's `Album`. */
export interface NativeAlbum {
  /** A `PHAssetCollection` local identifier on iOS, a MediaStore bucket id on Android. */
  id: string
  title: string
  /** Its photos and videos. */
  assetCount: number
}
