// The device's photo library, modelled on expo-media-library: save a photo
// or video, list assets newest first in pages, read an asset's file, and
// list, make and fill albums. nitro-ui 0.3.0 has no media API, so the native
// side is the app-local module in Modules/MediaLibrary: the Photos framework
// on iOS, MediaStore on Android.
//
// Each operation is a plain Effect (`saveToLibrary`, `getAssets`...) for other
// Effects to build on, and a `Command.Service` (`SaveToLibrary`,
// `GetAssets`...) for a component to issue. Both fail with the same typed
// errors. Permissions come from the Permissions module: `RequestPermissions`
// here is `Permissions.Request` for the right kind.
//
// An asset's `uri` is `ph://...` on iOS and `content://...` on Android, which
// an image view can't load by itself; `thumbnail(asset, size)` gives an
// `ImageLoader` for `h.image.source(...)`.
import { Command } from "@effect/ui"
import { MediaLibrary as NativeMediaLibrary, type NativeAsset } from "app-medialibrary"
import { Effect, Layer, Schema } from "effect"
import { ImageLoader } from "nitro-ui-renderer/hybrids"
import { PermissionResponse } from "./Permission"
import * as Permissions from "./Permissions"

// Errors

/**
 * The app hasn't been given the access this needs. Request it with
 * `RequestPermissions` (`writeOnly: true` is enough to save).
 */
export class MediaLibraryPermissionDenied extends Schema.TaggedError<MediaLibraryPermissionDenied>()(
  "MediaLibraryPermissionDenied",
  { message: Schema.String }
) {}

/** No file at the `localUri`, or no asset or album with that id the app can see. */
export class MediaLibraryNotFound extends Schema.TaggedError<MediaLibraryNotFound>()("MediaLibraryNotFound", {
  message: Schema.String
}) {}

/**
 * Anything else: the file isn't an image or video, the library refused the
 * change, or the platform can't do it (an empty album on Android).
 */
export class MediaLibraryFailed extends Schema.TaggedError<MediaLibraryFailed>()("MediaLibraryFailed", {
  message: Schema.String
}) {}

export const MediaLibraryError = Schema.Union([MediaLibraryPermissionDenied, MediaLibraryNotFound, MediaLibraryFailed])
export type MediaLibraryError = typeof MediaLibraryError.Type

// Shapes

export const MediaType = Schema.Literals(["photo", "video"])
export type MediaType = typeof MediaType.Type

/** A photo or video in the library, as Expo's `Asset`. */
export const Asset = Schema.Struct({
  /** A `PHAsset` local identifier on iOS, a MediaStore row id on Android. */
  id: Schema.String,
  filename: Schema.String,
  /** `ph://<id>` on iOS, `content://...` on Android. Show it with `thumbnail`. */
  uri: Schema.String,
  mediaType: MediaType,
  /** In pixels, as displayed. */
  width: Schema.Number,
  height: Schema.Number,
  /** Milliseconds since the epoch: when it was taken, or saved if that's unknown. */
  creationTime: Schema.Number,
  /** Milliseconds since the epoch. */
  modificationTime: Schema.Number,
  /** In seconds; 0 for a photo. */
  duration: Schema.Number
})
export type Asset = typeof Asset.Type

/** An asset and its file, as Expo's `AssetInfo`. */
export const AssetInfo = Schema.Struct({
  ...Asset.fields,
  /**
   * A `file://` URI of the full-size file, to read or upload. Undefined when
   * there's none: an iCloud download failed, or a slow-motion video on iOS.
   */
  localUri: Schema.optional(Schema.String)
})
export type AssetInfo = typeof AssetInfo.Type

/** One page of assets, as Expo's `PagedInfo`. */
export const PagedInfo = Schema.Struct({
  assets: Schema.Array(Asset),
  /** Pass as `after` for the next page. */
  endCursor: Schema.String,
  hasNextPage: Schema.Boolean,
  /** Every asset matching, across all pages. */
  totalCount: Schema.Number
})
export type PagedInfo = typeof PagedInfo.Type

/** An album, as Expo's `Album`. */
export const Album = Schema.Struct({
  /** A `PHAssetCollection` local identifier on iOS, a MediaStore bucket id on Android. */
  id: Schema.String,
  title: Schema.String,
  assetCount: Schema.Number
})
export type Album = typeof Album.Type

// Native

let native: NativeMediaLibrary | undefined
const getNative = () => (native ??= new NativeMediaLibrary())

const codes = {
  PermissionDenied: MediaLibraryPermissionDenied,
  NotFound: MediaLibraryNotFound,
  Failed: MediaLibraryFailed
} as const

/**
 * The native module starts each rejection with `[Code]`. Nitro puts the
 * method in front of it on iOS, and the exception's class name and stack
 * trace around it on Android, so look for it in the first line.
 */
const fromNative = (error: unknown): MediaLibraryError => {
  const firstLine = (error instanceof Error ? error.message : String(error)).split("\n")[0]!
  const match = /\[(PermissionDenied|NotFound|Failed)\]\s*(.*)$/.exec(firstLine)
  return match
    ? new codes[match[1] as keyof typeof codes]({ message: match[2]! })
    : new MediaLibraryFailed({ message: firstLine })
}

const call = <A>(run: (library: NativeMediaLibrary) => Promise<A>): Effect.Effect<A, MediaLibraryError> =>
  Effect.tryPromise({ try: () => run(getNative()), catch: fromNative })

// Nitro structs carry native state; copy out plain values.
const toAsset = (a: NativeAsset): Asset => ({
  id: a.id,
  filename: a.filename,
  uri: a.uri,
  mediaType: a.mediaType,
  width: a.width,
  height: a.height,
  creationTime: a.creationTime,
  modificationTime: a.modificationTime,
  duration: a.duration
})

// Plain Effects

/** Which kinds of media `getAssets` returns: one, several, or both by default. */
export type MediaTypeFilter = MediaType | ReadonlyArray<MediaType>

/** What `getAssets` takes, as Expo's `AssetsOptions`, trimmed. */
export interface AssetsOptions {
  /** Page size. Defaults to 20. */
  readonly first?: number | undefined
  /** The previous page's `endCursor`. */
  readonly after?: string | undefined
  /** Defaults to photos and videos. */
  readonly mediaType?: MediaTypeFilter | undefined
  /** An album's `id`: only its assets. */
  readonly album?: string | undefined
}

/**
 * Adds a local image or video (a `file://` URI, judged by its extension) to
 * the library. Needs only write access, so it can't say which asset it made:
 * use `createAsset` for that.
 */
export const saveToLibrary = (localUri: string): Effect.Effect<void, MediaLibraryError> =>
  call((library) => library.saveToLibrary(localUri))

/**
 * Adds a local image or video to the library, and to `album` when given,
 * and succeeds with the new asset. Needs read access on iOS.
 */
export const createAsset = (
  localUri: string,
  options?: { readonly album?: string | undefined }
): Effect.Effect<Asset, MediaLibraryError> =>
  call((library) => library.createAsset(localUri, options?.album)).pipe(Effect.map(toAsset))

/** One page of assets, newest first. Pass `endCursor` as `after` for the next. */
export const getAssets = (options?: AssetsOptions): Effect.Effect<PagedInfo, MediaLibraryError> => {
  const mediaType = options?.mediaType ?? ["photo", "video"]
  return call((library) =>
    library.getAssets({
      first: options?.first ?? 20,
      after: options?.after,
      mediaTypes: typeof mediaType === "string" ? [mediaType] : [...mediaType],
      albumId: options?.album
    })
  ).pipe(
    Effect.map(({ assets, endCursor, hasNextPage, totalCount }) => ({
      assets: assets.map(toAsset),
      endCursor,
      hasNextPage,
      totalCount
    }))
  )
}

/**
 * An asset with a local file for it. On iOS this may download the original
 * from iCloud, so it can take a while.
 */
export const getAssetInfo = (asset: Asset | string): Effect.Effect<AssetInfo, MediaLibraryError> =>
  call((library) => library.getAssetInfo(typeof asset === "string" ? asset : asset.id)).pipe(
    Effect.map(({ asset, localUri }) => ({ ...toAsset(asset), localUri }))
  )

/**
 * The albums with photos or videos. On iOS, the person's own albums (not
 * smart albums such as Recents); on Android, every folder holding media.
 */
export const getAlbums: Effect.Effect<ReadonlyArray<Album>, MediaLibraryError> = call((library) =>
  library.getAlbums()
).pipe(Effect.map((albums) => albums.map(({ id, title, assetCount }) => ({ id, title, assetCount }))))

/**
 * Makes an album, with `asset` in it when given. Android has no empty
 * albums (an album is a folder of media), so there it needs `asset`, which
 * it copies in; without one it fails with `MediaLibraryFailed`.
 */
export const createAlbum = (
  title: string,
  options?: { readonly asset?: string | undefined }
): Effect.Effect<Album, MediaLibraryError> =>
  call((library) => library.createAlbum(title, options?.asset)).pipe(
    Effect.map(({ id, title, assetCount }) => ({ id, title, assetCount }))
  )

/** Puts assets in an album: a reference on iOS, a copy of each file on Android. */
export const addAssetsToAlbum = (
  assets: ReadonlyArray<string>,
  album: string
): Effect.Effect<void, MediaLibraryError> => call((library) => library.addAssetsToAlbum([...assets], album))

/**
 * The library permission's state: full access, or with `writeOnly` only
 * adding photos. iOS reports a partial selection as `limited`, as does
 * Android 14 for selected photos.
 */
export const getPermissions = (
  options?: { readonly writeOnly?: boolean | undefined }
): Effect.Effect<PermissionResponse, Permissions.PermissionFailed> =>
  Permissions.get(options?.writeOnly ? "media-library-write-only" : "media-library")

/** Asks for the library permission, as `getPermissions` reports it. */
export const requestPermissions = (
  options?: { readonly writeOnly?: boolean | undefined }
): Effect.Effect<PermissionResponse, Permissions.PermissionFailed> =>
  Permissions.request(options?.writeOnly ? "media-library-write-only" : "media-library")

// Images

/** A thumbnail's size in pixels. */
export interface ThumbnailSize {
  readonly width: number
  readonly height: number
}

// One loader per asset and size: the image element only reuses a source
// that's the same object, and builders run on every render. Map order makes
// this least-recently-used.
const MAX_THUMBNAILS = 128
const thumbnails = new Map<string, ImageLoader>()

/**
 * An `ImageLoader` showing the asset (a video's first frame) at about
 * `size` pixels, its aspect ratio kept: `h.image.source(MediaLibrary.thumbnail(asset, { width: 300, height: 300 }))`.
 * It loads when the view first shows; it needs read access.
 */
export const thumbnail = (asset: Asset | string, size: ThumbnailSize): ImageLoader => {
  const id = typeof asset === "string" ? asset : asset.id
  const width = Math.max(1, Math.round(size.width))
  const height = Math.max(1, Math.round(size.height))
  const key = `${id}@${width}x${height}`
  const cached = thumbnails.get(key)
  if (cached !== undefined) {
    thumbnails.delete(key)
    thumbnails.set(key, cached)
    return cached
  }
  const loader = new ImageLoader(() => getNative().loadThumbnail(id, width, height))
  thumbnails.set(key, loader)
  if (thumbnails.size > MAX_THUMBNAILS) thumbnails.delete(thumbnails.keys().next().value!)
  return loader
}

// Commands. Each runs the plain Effect above.

const WriteOnly = { writeOnly: Schema.optional(Schema.Boolean) }

/** `saveToLibrary` as a Command. Succeeds with the `localUri` it saved. */
export class SaveToLibrary extends Command.Service<SaveToLibrary>()("effect-ui-nitro/MediaLibrary/SaveToLibrary", {
  args: { localUri: Schema.String },
  success: Schema.String,
  error: MediaLibraryError
}) {
  static readonly layer = this.toLayer(({ localUri }) => saveToLibrary(localUri).pipe(Effect.as(localUri)))
}

/** `createAsset` as a Command. */
export class CreateAsset extends Command.Service<CreateAsset>()("effect-ui-nitro/MediaLibrary/CreateAsset", {
  args: { localUri: Schema.String, album: Schema.optional(Schema.String) },
  success: Asset,
  error: MediaLibraryError
}) {
  static readonly layer = this.toLayer(({ localUri, album }) => createAsset(localUri, { album }))
}

/** `getAssets` as a Command. */
export class GetAssets extends Command.Service<GetAssets>()("effect-ui-nitro/MediaLibrary/GetAssets", {
  args: {
    first: Schema.optional(Schema.Number),
    after: Schema.optional(Schema.String),
    mediaType: Schema.optional(Schema.Union([MediaType, Schema.Array(MediaType)])),
    album: Schema.optional(Schema.String)
  },
  success: PagedInfo,
  error: MediaLibraryError
}) {
  static readonly layer = this.toLayer((options) => getAssets(options))
}

/** `getAssetInfo` as a Command, by asset id. */
export class GetAssetInfo extends Command.Service<GetAssetInfo>()("effect-ui-nitro/MediaLibrary/GetAssetInfo", {
  args: { asset: Schema.String },
  success: AssetInfo,
  error: MediaLibraryError
}) {
  static readonly layer = this.toLayer(({ asset }) => getAssetInfo(asset))
}

/** `getAlbums` as a Command. */
export class GetAlbums extends Command.Service<GetAlbums>()("effect-ui-nitro/MediaLibrary/GetAlbums", {
  success: Schema.Array(Album),
  error: MediaLibraryError
}) {
  static readonly layer = this.toLayer(() => getAlbums)
}

/** `createAlbum` as a Command. */
export class CreateAlbum extends Command.Service<CreateAlbum>()("effect-ui-nitro/MediaLibrary/CreateAlbum", {
  args: { title: Schema.String, asset: Schema.optional(Schema.String) },
  success: Album,
  error: MediaLibraryError
}) {
  static readonly layer = this.toLayer(({ title, asset }) => createAlbum(title, { asset }))
}

/** `addAssetsToAlbum` as a Command. Succeeds with the album id. */
export class AddAssetsToAlbum extends Command.Service<AddAssetsToAlbum>()(
  "effect-ui-nitro/MediaLibrary/AddAssetsToAlbum",
  {
    args: { assets: Schema.Array(Schema.String), album: Schema.String },
    success: Schema.String,
    error: MediaLibraryError
  }
) {
  static readonly layer = this.toLayer(({ assets, album }) => addAssetsToAlbum(assets, album).pipe(Effect.as(album)))
}

/** `getPermissions` as a Command. */
export class GetPermissions extends Command.Service<GetPermissions>()("effect-ui-nitro/MediaLibrary/GetPermissions", {
  args: WriteOnly,
  success: PermissionResponse,
  error: Permissions.PermissionFailed
}) {
  static readonly layer = this.toLayer(({ writeOnly }) => getPermissions({ writeOnly }))
}

/** `requestPermissions` as a Command. One request runs at a time, as with `Permissions.Request`. */
export class RequestPermissions extends Command.Service<RequestPermissions>()(
  "effect-ui-nitro/MediaLibrary/RequestPermissions",
  {
    args: WriteOnly,
    success: PermissionResponse,
    error: Permissions.PermissionFailed
  }
) {
  static readonly layer = this.toLayer(({ writeOnly }) => requestPermissions({ writeOnly }))
}

/** Every media library Command, for a component's or app's requirements. */
export type Commands =
  | SaveToLibrary
  | CreateAsset
  | GetAssets
  | GetAssetInfo
  | GetAlbums
  | CreateAlbum
  | AddAssetsToAlbum
  | GetPermissions
  | RequestPermissions

/** The live implementations of every media library Command. NitroApp provides it. */
export const layer = Layer.mergeAll(
  SaveToLibrary.layer,
  CreateAsset.layer,
  GetAssets.layer,
  GetAssetInfo.layer,
  GetAlbums.layer,
  CreateAlbum.layer,
  AddAssetsToAlbum.layer,
  GetPermissions.layer,
  RequestPermissions.layer
)
