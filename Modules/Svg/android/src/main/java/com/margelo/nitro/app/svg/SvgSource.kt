package com.margelo.nitro.app.svg

import com.caverock.androidsvg.SVG
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.Future

/** Why a source didn't draw. */
internal class SvgFailure(val error: SvgError) : Exception(error.message)

/** Parses markup and reads URIs into AndroidSVG documents. */
internal object SvgSource {
  private val executor = Executors.newCachedThreadPool()

  fun parse(text: String): SVG {
    val svg = try {
      SVG.getFromString(text)
    } catch (error: Exception) {
      throw SvgFailure(SvgError(SvgErrorKind.INVALIDSVG, error.message ?: "The data isn't an SVG document.", null))
    }
    // Without a viewBox, AndroidSVG draws at its own size instead of scaling to the view.
    if (svg.documentViewBox == null && svg.documentWidth > 0f && svg.documentHeight > 0f) {
      svg.setDocumentViewBox(0f, 0f, svg.documentWidth, svg.documentHeight)
    }
    return svg
  }

  /** Reads and parses `uri` on a worker thread. `done` runs there too. */
  fun load(uri: String, done: (Result<SVG>) -> Unit): Future<*> = executor.submit {
    done(runCatching { parse(read(uri)) })
  }

  private fun read(uri: String): String {
    val parsed = try {
      URI(uri)
    } catch (error: Exception) {
      throw loadFailed("\"$uri\" isn't a URI.")
    }
    return when (parsed.scheme?.lowercase()) {
      "file" -> try {
        File(parsed).readText()
      } catch (error: IOException) {
        throw loadFailed(error.message ?: "Couldn't read $uri.")
      }
      "http", "https" -> download(URL(uri))
      else -> throw loadFailed("Unsupported URI scheme \"${parsed.scheme}\"; use https:// or file://.")
    }
  }

  private fun download(url: URL): String {
    val connection = try {
      url.openConnection() as HttpURLConnection
    } catch (error: IOException) {
      throw loadFailed(error.message ?: "Couldn't connect to $url.")
    }
    try {
      connection.connectTimeout = 15_000
      connection.readTimeout = 30_000
      val status = connection.responseCode
      if (status !in 200..299) throw SvgFailure(SvgError(SvgErrorKind.LOADFAILED, "HTTP $status", status.toDouble()))
      return connection.inputStream.bufferedReader().use { it.readText() }
    } catch (error: IOException) {
      throw loadFailed(error.message ?: "Couldn't download $url.")
    } finally {
      connection.disconnect()
    }
  }

  private fun loadFailed(message: String) = SvgFailure(SvgError(SvgErrorKind.LOADFAILED, message, null))
}
