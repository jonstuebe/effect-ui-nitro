package com.margelo.nitro.app.filesystem

import android.net.Uri
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.StandardCharsets
import java.nio.file.AccessDeniedException
import java.nio.file.FileAlreadyExistsException
import java.nio.file.FileSystemException
import java.nio.file.Files
import java.nio.file.NoSuchFileException
import java.nio.file.Path
import java.nio.file.Paths
import java.nio.file.StandardCopyOption
import java.nio.file.StandardOpenOption
import java.nio.file.attribute.BasicFileAttributes
import java.util.Base64

/** A rejection JavaScript can type: the message starts with its `[Code]`. */
class FileSystemError(code: String, message: String, cause: Throwable? = null) :
  Exception("[$code] $message", cause)

/**
 * The app's files, through `java.nio.file` (API 26+), whose exceptions say
 * what went wrong where `java.io.File` only returns false. Every call runs on
 * the IO pool, off the JS thread; downloads use `HttpURLConnection`, so the
 * module needs no networking library.
 *
 * The common cases (missing file, existing destination) are checked up front
 * so their messages name the right path; `failure` maps what's left.
 */
class HybridFileSystem : HybridFileSystemSpec() {
  private val context get() = AndroidHost.context.applicationContext

  override val documentDirectory: String
    get() = directoryUri(context.filesDir)

  override val cacheDirectory: String
    get() = directoryUri(context.cacheDir)

  override fun readText(uri: String, encoding: FileEncoding): Promise<String> = Promise.parallel {
    val path = filePath(uri)
    requireFile(path, uri)
    val bytes = attempt(uri) { Files.readAllBytes(path) }
    when (encoding) {
      FileEncoding.UTF8 -> try {
        // A strict decoder, so binary data fails instead of turning into U+FFFD.
        StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString()
      } catch (error: CharacterCodingException) {
        throw FileSystemError("Failed", "$uri isn't UTF-8 text. Read it as base64.", error)
      }
      FileEncoding.BASE64 -> Base64.getEncoder().encodeToString(bytes)
    }
  }

  override fun writeText(uri: String, contents: String, encoding: FileEncoding, append: Boolean): Promise<Unit> =
    Promise.parallel {
      val path = filePath(uri)
      requireParent(path)
      if (Files.isDirectory(path)) throw FileSystemError("Failed", "$uri is a directory.")
      val bytes = when (encoding) {
        FileEncoding.UTF8 -> contents.toByteArray(StandardCharsets.UTF_8)
        FileEncoding.BASE64 -> try {
          Base64.getMimeDecoder().decode(contents)
        } catch (error: IllegalArgumentException) {
          throw FileSystemError("Failed", "The contents aren't valid base64.", error)
        }
      }
      attempt(uri) {
        if (append) {
          Files.write(path, bytes, StandardOpenOption.CREATE, StandardOpenOption.APPEND)
        } else {
          // Write beside it, then swap it in, so a reader never sees half a file.
          val temporary = Files.createTempFile(path.parent, ".${path.fileName}", ".tmp")
          try {
            Files.write(temporary, bytes)
            Files.move(temporary, path, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
          } finally {
            Files.deleteIfExists(temporary)
          }
        }
      }
    }

  override fun info(uri: String): Promise<FileInfo> = Promise.parallel {
    val path = filePath(uri)
    if (!Files.exists(path)) {
      FileInfo(uri, exists = false, isDirectory = false, size = null, modificationTime = null)
    } else {
      val attributes = attempt(uri) { Files.readAttributes(path, BasicFileAttributes::class.java) }
      FileInfo(
        uri,
        exists = true,
        isDirectory = attributes.isDirectory,
        size = attributes.size().toDouble(),
        modificationTime = attributes.lastModifiedTime().toMillis().toDouble()
      )
    }
  }

  override fun remove(uri: String, idempotent: Boolean): Promise<Unit> = Promise.parallel {
    val path = filePath(uri)
    if (!Files.exists(path)) {
      if (!idempotent) throw FileSystemError("NotFound", "There's nothing at $uri.")
    } else {
      attempt(uri) { deleteRecursively(path) }
    }
  }

  override fun makeDirectory(uri: String, intermediates: Boolean): Promise<Unit> = Promise.parallel {
    val path = filePath(uri)
    if (Files.exists(path)) {
      // Like `mkdir -p`: with intermediates, an existing directory is fine.
      if (!(intermediates && Files.isDirectory(path))) throw FileSystemError("AlreadyExists", "$uri already exists.")
    } else {
      if (!intermediates) requireParent(path)
      attempt(uri) { if (intermediates) Files.createDirectories(path) else Files.createDirectory(path) }
    }
  }

  override fun list(uri: String): Promise<Array<String>> = Promise.parallel {
    val path = filePath(uri)
    if (!Files.exists(path)) throw FileSystemError("NotFound", "There's no directory at $uri.")
    if (!Files.isDirectory(path)) throw FileSystemError("Failed", "$uri isn't a directory.")
    attempt(uri) {
      Files.newDirectoryStream(path).use { entries -> entries.map { it.fileName.toString() } }
    }.sorted().toTypedArray()
  }

  override fun copy(from: String, to: String, overwrite: Boolean): Promise<Unit> = Promise.parallel {
    val (source, destination) = relocation(from, to, overwrite)
    attempt(to) { copyRecursively(source, destination) }
  }

  override fun move(from: String, to: String, overwrite: Boolean): Promise<Unit> = Promise.parallel {
    val (source, destination) = relocation(from, to, overwrite)
    attempt(to) { Files.move(source, destination) }
  }

  override fun download(url: String, to: String, options: DownloadOptions): Promise<DownloadResult> = Promise.parallel {
    val source = try {
      URL(url).also { require(it.protocol == "http" || it.protocol == "https") }
    } catch (error: Exception) {
      throw FileSystemError("Failed", "\"$url\" isn't an http or https URL.", error)
    }
    val destination = filePath(to)
    requireParent(destination)
    val overwrite = options.overwrite ?: false
    // Checked before downloading, so a refused download costs nothing.
    requireVacant(destination, to, overwrite)

    val connection = try {
      source.openConnection() as HttpURLConnection
    } catch (error: IOException) {
      throw networkError(error)
    }
    try {
      options.headers?.forEach { (name, value) -> connection.setRequestProperty(name, value) }
      val status = try {
        connection.responseCode
      } catch (error: IOException) {
        throw networkError(error)
      }
      if (status !in 200..299) {
        val reason = connection.responseMessage?.takeIf { it.isNotBlank() }?.let { " ($it)" } ?: ""
        throw FileSystemError("Network $status", "The server answered $status$reason.")
      }
      val temporary = attempt(to) { Files.createTempFile(destination.parent, ".${destination.fileName}", ".download") }
      try {
        try {
          connection.inputStream.use { input -> Files.copy(input, temporary, StandardCopyOption.REPLACE_EXISTING) }
        } catch (error: IOException) {
          throw if (error is FileSystemException) failure(error, to) else networkError(error)
        }
        requireVacant(destination, to, overwrite)
        attempt(to) { Files.move(temporary, destination) }
      } finally {
        Files.deleteIfExists(temporary)
      }
      DownloadResult(
        to,
        status.toDouble(),
        Files.size(destination).toDouble(),
        connection.contentType?.substringBefore(';')?.trim()
      )
    } finally {
      connection.disconnect()
    }
  }

  private fun directoryUri(directory: File): String = Uri.fromFile(directory).toString().trimEnd('/') + "/"

  private fun filePath(uri: String): Path = try {
    val parsed = URI(uri)
    require(parsed.scheme == "file")
    Paths.get(parsed)
  } catch (error: Exception) {
    throw FileSystemError("Failed", "\"$uri\" isn't a file:// URI.", error)
  }

  private fun requireFile(path: Path, uri: String) {
    if (!Files.exists(path)) throw FileSystemError("NotFound", "There's no file at $uri.")
    if (Files.isDirectory(path)) throw FileSystemError("Failed", "$uri is a directory.")
  }

  private fun requireParent(path: Path) {
    val parent = path.parent
    if (parent == null || !Files.isDirectory(parent)) {
      throw FileSystemError("NotFound", "The directory ${parent?.let { directoryUri(it.toFile()) }} doesn't exist.")
    }
  }

  private fun requireVacant(path: Path, uri: String, overwrite: Boolean) {
    if (!Files.exists(path)) return
    if (!overwrite) throw FileSystemError("AlreadyExists", "$uri already exists.")
    attempt(uri) { deleteRecursively(path) }
  }

  /** Checks a copy or move, and clears an existing destination when overwriting. */
  private fun relocation(from: String, to: String, overwrite: Boolean): Pair<Path, Path> {
    val source = filePath(from)
    val destination = filePath(to)
    if (!Files.exists(source)) throw FileSystemError("NotFound", "There's nothing at $from.")
    requireParent(destination)
    // Overwriting deletes the destination first, which would delete the
    // source too when it's the same path or inside it.
    val sourceReal = source.toRealPath()
    val destinationReal = destination.parent.toRealPath().resolve(destination.fileName)
    if (sourceReal.startsWith(destinationReal) || destinationReal.startsWith(sourceReal)) {
      throw FileSystemError("Failed", "Can't copy or move $from onto or into itself.")
    }
    requireVacant(destination, to, overwrite)
    return source to destination
  }

  private fun deleteRecursively(path: Path) {
    if (Files.isDirectory(path)) {
      Files.newDirectoryStream(path).use { entries -> entries.forEach { deleteRecursively(it) } }
    }
    Files.delete(path)
  }

  private fun copyRecursively(source: Path, destination: Path) {
    Files.copy(source, destination, StandardCopyOption.COPY_ATTRIBUTES)
    if (Files.isDirectory(source)) {
      Files.newDirectoryStream(source).use { entries ->
        entries.forEach { copyRecursively(it, destination.resolve(it.fileName.toString())) }
      }
    }
  }

  private fun networkError(error: IOException) =
    FileSystemError("Network", error.message ?: error.javaClass.simpleName, error)

  /** Runs a `java.nio.file` call, giving its error a code. */
  private fun <T> attempt(uri: String, run: () -> T): T = try {
    run()
  } catch (error: FileSystemError) {
    throw error
  } catch (error: IOException) {
    throw failure(error, uri)
  } catch (error: SecurityException) {
    throw FileSystemError("PermissionDenied", "The app isn't allowed to access $uri.", error)
  }

  private fun failure(error: IOException, uri: String): FileSystemError {
    // Other errnos (EROFS, EPERM) arrive as a plain FileSystemException with the strerror text.
    val reason = (error as? FileSystemException)?.reason ?: ""
    return when {
      error is NoSuchFileException -> FileSystemError("NotFound", "There's nothing at $uri.", error)
      error is FileAlreadyExistsException -> FileSystemError("AlreadyExists", "$uri already exists.", error)
      error is AccessDeniedException ||
        reason.contains("Read-only file system") ||
        reason.contains("Operation not permitted") ||
        reason.contains("Permission denied") ->
        FileSystemError("PermissionDenied", "The app isn't allowed to access $uri.", error)
      else -> FileSystemError("Failed", error.message ?: error.javaClass.simpleName, error)
    }
  }

  companion object : HybridFileSystemSpec.Companion {
    override fun constructor() = HybridFileSystem()
  }
}
