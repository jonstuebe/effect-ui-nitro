import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/FileSystem'

/** How text crosses the bridge: as UTF-8, or as the file's bytes in base64. */
export type FileEncoding = 'utf8' | 'base64'

/** What's at a path. A missing path is `exists: false`, not an error. */
export interface FileInfo {
  uri: string
  exists: boolean
  isDirectory: boolean
  /** In bytes. A directory's size is its own entry's, not its contents'. */
  size?: number
  /** Milliseconds since the epoch. */
  modificationTime?: number
}

export interface DownloadOptions {
  /** Request headers. */
  headers?: Record<string, string>
  /** Replace a file already at the destination instead of rejecting. */
  overwrite?: boolean
}

export interface DownloadResult {
  /** Where the file was written: the `to` passed in. */
  uri: string
  /** The HTTP status, always 2xx: other statuses reject. */
  status: number
  /** Bytes written. */
  size: number
  /** The response's `Content-Type`, when it had one. */
  mimeType?: string
}

/**
 * The app's files: Foundation's `FileManager` on iOS, `java.nio.file` on
 * Android. Paths are `file://` URIs, as in Expo. Every method runs off the
 * JS thread.
 *
 * Rejections start with a code in brackets, so JavaScript can type them:
 * `[NotFound]`, `[AlreadyExists]`, `[PermissionDenied]`, `[Network]` (or
 * `[Network 404]` with the HTTP status) and `[Failed]` for anything else.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridFileSystem' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridFileSystem' } })
export declare class FileSystem extends HybridObject {
  public constructor()
  /** Files the system keeps until the app deletes them. Ends in `/`. */
  readonly documentDirectory: string
  /** Files the system may delete when storage runs low. Ends in `/`. */
  readonly cacheDirectory: string

  readText(uri: string, encoding: FileEncoding): Promise<string>
  /** Creates the file, or replaces or appends to it. Its directory must exist. */
  writeText(uri: string, contents: string, encoding: FileEncoding, append: boolean): Promise<void>
  info(uri: string): Promise<FileInfo>
  /** Deletes a file, or a directory with everything in it. */
  remove(uri: string, idempotent: boolean): Promise<void>
  makeDirectory(uri: string, intermediates: boolean): Promise<void>
  /** The names of a directory's entries, sorted. */
  list(uri: string): Promise<string[]>
  /** `to` is the destination's own path, not a directory to put it in. */
  copy(from: string, to: string, overwrite: boolean): Promise<void>
  move(from: string, to: string, overwrite: boolean): Promise<void>
  /** Downloads `url` to the file at `to`. Its directory must exist. */
  download(url: string, to: string, options: DownloadOptions): Promise<DownloadResult>
}
