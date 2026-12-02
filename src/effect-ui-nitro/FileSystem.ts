// The app's files, modelled on expo-file-system: the document and cache
// directories, text in UTF-8 or base64, info, delete, make directory, list,
// copy, move and download. nitro-ui 0.3.0 has no file API, so the native side
// is the app-local module in Modules/FileSystem.
//
// Paths are `file://` URIs, as in Expo; `Paths.document` and `Paths.cache`
// are the roots and `Paths.join` builds on them. Each operation is two things:
// a plain Effect (`readText`, `writeText`...) for other Effects to build on,
// such as saving what an image picker or recorder hands back, and a
// `Command.Service` (`ReadFile`, `WriteFile`...) for a component to issue.
// Both fail with the same typed errors.
import { Command } from "@effect/ui"
import { FileSystem as NativeFileSystem } from "app-filesystem"
import { Effect, Layer, Schema } from "effect"

// Errors

/** Nothing at the path, or the directory it goes in doesn't exist. */
export class FileNotFound extends Schema.TaggedError<FileNotFound>()("FileNotFound", {
  message: Schema.String
}) {}

/** Something is already at the destination, and the call didn't ask to overwrite it. */
export class FileAlreadyExists extends Schema.TaggedError<FileAlreadyExists>()("FileAlreadyExists", {
  message: Schema.String
}) {}

/** The system won't let the app read or write there: outside its sandbox, or read-only. */
export class FilePermissionDenied extends Schema.TaggedError<FilePermissionDenied>()("FilePermissionDenied", {
  message: Schema.String
}) {}

/** A download failed: no connection, an unknown host, or a non-2xx `status`. */
export class NetworkError extends Schema.TaggedError<NetworkError>()("NetworkError", {
  message: Schema.String,
  status: Schema.optional(Schema.Number)
}) {}

/** Anything else: not a `file://` URI, a directory where a file was expected, bad base64... */
export class FileSystemFailed extends Schema.TaggedError<FileSystemFailed>()("FileSystemFailed", {
  message: Schema.String
}) {}

export const FileSystemError = Schema.Union([
  FileNotFound,
  FileAlreadyExists,
  FilePermissionDenied,
  NetworkError,
  FileSystemFailed
])
export type FileSystemError = typeof FileSystemError.Type

// Shapes

/** `utf8` reads and writes text; `base64` reads and writes the file's bytes. */
export const Encoding = Schema.Literals(["utf8", "base64"])
export type Encoding = typeof Encoding.Type

/** What's at a path. A missing path is `exists: false`, not a failure. */
export const FileInfo = Schema.Struct({
  uri: Schema.String,
  exists: Schema.Boolean,
  isDirectory: Schema.Boolean,
  /** In bytes. */
  size: Schema.optional(Schema.Number),
  /** Milliseconds since the epoch. */
  modificationTime: Schema.optional(Schema.Number)
})
export type FileInfo = typeof FileInfo.Type

export const DownloadResult = Schema.Struct({
  /** Where the file was written. */
  uri: Schema.String,
  /** The HTTP status, always 2xx. */
  status: Schema.Number,
  /** Bytes written. */
  size: Schema.Number,
  /** The response's `Content-Type`, without parameters. */
  mimeType: Schema.optional(Schema.String)
})
export type DownloadResult = typeof DownloadResult.Type

// Native

let native: NativeFileSystem | undefined
const getNative = () => (native ??= new NativeFileSystem())

const codes = {
  NotFound: FileNotFound,
  AlreadyExists: FileAlreadyExists,
  PermissionDenied: FilePermissionDenied,
  Failed: FileSystemFailed
} as const

/**
 * The native modules start each rejection with `[Code]`, or `[Network 404]`.
 * Nitro puts the method in front of it on iOS, and the exception's class name
 * and stack trace around it on Android, so look for it in the first line.
 */
const fromNative = (error: unknown): FileSystemError => {
  const firstLine = (error instanceof Error ? error.message : String(error)).split("\n")[0]!
  const match = /\[(NotFound|AlreadyExists|PermissionDenied|Network|Failed)(?: (\d+))?\]\s*(.*)$/.exec(firstLine)
  if (!match) return new FileSystemFailed({ message: firstLine })
  const code = match[1] as keyof typeof codes | "Network"
  const status = match[2]
  const message = match[3]!
  return code === "Network"
    ? new NetworkError({ message, status: status === undefined ? undefined : Number(status) })
    : new codes[code]({ message })
}

const call = <A>(run: (fs: NativeFileSystem) => Promise<A>): Effect.Effect<A, FileSystemError> =>
  Effect.tryPromise({ try: () => run(getNative()), catch: fromNative })

// Paths

const joinUri = (base: string, ...parts: ReadonlyArray<string>): string =>
  parts.reduce(
    (uri, part) => (part === "" ? uri : `${uri.replace(/\/+$/, "")}/${part.replace(/^\/+/, "")}`),
    base
  )

/**
 * The app's directories, as `file://` URIs ending in `/`. `document` keeps
 * files until the app deletes them (and iCloud backs it up on iOS); the
 * system may clear `cache` when storage runs low.
 */
export const Paths = {
  get document(): string {
    return getNative().documentDirectory
  },
  get cache(): string {
    return getNative().cacheDirectory
  },
  /** Joins path segments onto a URI: `Paths.join(Paths.document, "notes", "a.txt")`. */
  join: joinUri
}

// Plain Effects

/** Reads a file as UTF-8 text, or its bytes as base64. */
export const readText = (
  uri: string,
  options?: { readonly encoding?: Encoding | undefined }
): Effect.Effect<string, FileSystemError> => call((fs) => fs.readText(uri, options?.encoding ?? "utf8"))

/**
 * Writes a file, replacing it unless `append` is set. With `encoding:
 * "base64"`, `contents` is the file's bytes in base64. The directory must
 * exist: `makeDirectory` it first.
 */
export const writeText = (
  uri: string,
  contents: string,
  options?: { readonly encoding?: Encoding | undefined; readonly append?: boolean | undefined }
): Effect.Effect<void, FileSystemError> =>
  call((fs) => fs.writeText(uri, contents, options?.encoding ?? "utf8", options?.append ?? false))

/** What's at `uri`: whether it exists, is a directory, its size and modification time. */
export const getInfo = (uri: string): Effect.Effect<FileInfo, FileSystemError> =>
  call((fs) => fs.info(uri)).pipe(
    Effect.map(({ uri, exists, isDirectory, size, modificationTime }) => ({
      uri,
      exists,
      isDirectory,
      size,
      modificationTime
    }))
  )

/**
 * Deletes a file, or a directory and everything in it. Fails with
 * `FileNotFound` when nothing is there, unless `idempotent` is set.
 */
export const remove = (
  uri: string,
  options?: { readonly idempotent?: boolean | undefined }
): Effect.Effect<void, FileSystemError> => call((fs) => fs.remove(uri, options?.idempotent ?? false))

/**
 * Makes a directory. With `intermediates`, also its missing parents, and an
 * existing directory is fine (`mkdir -p`); without, it fails with
 * `FileAlreadyExists` or `FileNotFound`.
 */
export const makeDirectory = (
  uri: string,
  options?: { readonly intermediates?: boolean | undefined }
): Effect.Effect<void, FileSystemError> => call((fs) => fs.makeDirectory(uri, options?.intermediates ?? false))

/** The names of a directory's entries, sorted. */
export const list = (uri: string): Effect.Effect<ReadonlyArray<string>, FileSystemError> =>
  call((fs) => fs.list(uri))

/**
 * Copies a file or directory to `to`, the copy's own path. Fails with
 * `FileAlreadyExists` when something is there, unless `overwrite` is set.
 */
export const copy = (options: {
  readonly from: string
  readonly to: string
  readonly overwrite?: boolean | undefined
}): Effect.Effect<void, FileSystemError> => call((fs) => fs.copy(options.from, options.to, options.overwrite ?? false))

/** Moves or renames a file or directory to `to`. Overwrites like `copy`. */
export const move = (options: {
  readonly from: string
  readonly to: string
  readonly overwrite?: boolean | undefined
}): Effect.Effect<void, FileSystemError> => call((fs) => fs.move(options.from, options.to, options.overwrite ?? false))

/**
 * Downloads `url` to the file at `to`, whose directory must exist. Fails
 * with `NetworkError` when the request fails or answers other than 2xx, and
 * with `FileAlreadyExists` when the file is there, unless `overwrite` is set.
 */
export const download = (
  url: string,
  to: string,
  options?: {
    readonly headers?: Readonly<Record<string, string>> | undefined
    readonly overwrite?: boolean | undefined
  }
): Effect.Effect<DownloadResult, FileSystemError> =>
  call((fs) => fs.download(url, to, { headers: options?.headers, overwrite: options?.overwrite })).pipe(
    Effect.map(({ uri, status, size, mimeType }) => ({ uri, status, size, mimeType }))
  )

// Commands. Each runs the plain Effect above. The ones that change files
// succeed with the URI they changed, so a component knows which call ended.

const Overwrite = { overwrite: Schema.optional(Schema.Boolean) }

/** `readText` as a Command. */
export class ReadFile extends Command.Service<ReadFile>()("effect-ui-nitro/FileSystem/ReadFile", {
  args: { uri: Schema.String, encoding: Schema.optional(Encoding) },
  success: Schema.String,
  error: FileSystemError
}) {
  static readonly layer = this.toLayer(({ uri, encoding }) => readText(uri, { encoding }))
}

/** `writeText` as a Command. Succeeds with `uri`. */
export class WriteFile extends Command.Service<WriteFile>()("effect-ui-nitro/FileSystem/WriteFile", {
  args: {
    uri: Schema.String,
    contents: Schema.String,
    encoding: Schema.optional(Encoding),
    append: Schema.optional(Schema.Boolean)
  },
  success: Schema.String,
  error: FileSystemError
}) {
  static readonly layer = this.toLayer(({ uri, contents, encoding, append }) =>
    writeText(uri, contents, { encoding, append }).pipe(Effect.as(uri))
  )
}

/** `getInfo` as a Command. */
export class GetInfo extends Command.Service<GetInfo>()("effect-ui-nitro/FileSystem/GetInfo", {
  args: { uri: Schema.String },
  success: FileInfo,
  error: FileSystemError
}) {
  static readonly layer = this.toLayer(({ uri }) => getInfo(uri))
}

/** `remove` as a Command. Succeeds with `uri`. */
export class DeleteFile extends Command.Service<DeleteFile>()("effect-ui-nitro/FileSystem/DeleteFile", {
  args: { uri: Schema.String, idempotent: Schema.optional(Schema.Boolean) },
  success: Schema.String,
  error: FileSystemError
}) {
  static readonly layer = this.toLayer(({ uri, idempotent }) => remove(uri, { idempotent }).pipe(Effect.as(uri)))
}

/** `makeDirectory` as a Command. Succeeds with `uri`. */
export class MakeDirectory extends Command.Service<MakeDirectory>()("effect-ui-nitro/FileSystem/MakeDirectory", {
  args: { uri: Schema.String, intermediates: Schema.optional(Schema.Boolean) },
  success: Schema.String,
  error: FileSystemError
}) {
  static readonly layer = this.toLayer(({ uri, intermediates }) =>
    makeDirectory(uri, { intermediates }).pipe(Effect.as(uri))
  )
}

/** `list` as a Command. */
export class ListDirectory extends Command.Service<ListDirectory>()("effect-ui-nitro/FileSystem/ListDirectory", {
  args: { uri: Schema.String },
  success: Schema.Array(Schema.String),
  error: FileSystemError
}) {
  static readonly layer = this.toLayer(({ uri }) => list(uri))
}

/** `copy` as a Command. Succeeds with `to`. */
export class CopyFile extends Command.Service<CopyFile>()("effect-ui-nitro/FileSystem/CopyFile", {
  args: { from: Schema.String, to: Schema.String, ...Overwrite },
  success: Schema.String,
  error: FileSystemError
}) {
  static readonly layer = this.toLayer((args) => copy(args).pipe(Effect.as(args.to)))
}

/** `move` as a Command. Succeeds with `to`. */
export class MoveFile extends Command.Service<MoveFile>()("effect-ui-nitro/FileSystem/MoveFile", {
  args: { from: Schema.String, to: Schema.String, ...Overwrite },
  success: Schema.String,
  error: FileSystemError
}) {
  static readonly layer = this.toLayer((args) => move(args).pipe(Effect.as(args.to)))
}

/** `download` as a Command. */
export class DownloadFile extends Command.Service<DownloadFile>()("effect-ui-nitro/FileSystem/DownloadFile", {
  args: {
    url: Schema.String,
    to: Schema.String,
    headers: Schema.optional(Schema.Record(Schema.String, Schema.String)),
    ...Overwrite
  },
  success: DownloadResult,
  error: FileSystemError
}) {
  static readonly layer = this.toLayer(({ url, to, headers, overwrite }) => download(url, to, { headers, overwrite }))
}

/** Every file-system Command, for a component's or app's requirements. */
export type Commands =
  | ReadFile
  | WriteFile
  | GetInfo
  | DeleteFile
  | MakeDirectory
  | ListDirectory
  | CopyFile
  | MoveFile
  | DownloadFile

/** The live implementations of every file-system Command. NitroApp provides it. */
export const layer = Layer.mergeAll(
  ReadFile.layer,
  WriteFile.layer,
  GetInfo.layer,
  DeleteFile.layer,
  MakeDirectory.layer,
  ListDirectory.layer,
  CopyFile.layer,
  MoveFile.layer,
  DownloadFile.layer
)
