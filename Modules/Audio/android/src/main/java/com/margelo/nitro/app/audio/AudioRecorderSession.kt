package com.margelo.nitro.app.audio

import android.content.Context
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import java.io.File
import java.util.UUID
import kotlin.math.log10

/**
 * One recording: a `MediaRecorder` writing AAC to an `.m4a` in the cache
 * directory, as expo-audio's Android recorder does. MediaRecorder doesn't
 * report its length, so this times it, pauses excluded.
 */
class AudioRecorderSession(context: Context, private val options: RecordingOptions) {
  val file = File(context.cacheDir, "recording-${UUID.randomUUID()}.m4a")
  private val recorder: MediaRecorder =
    if (Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else @Suppress("DEPRECATION") MediaRecorder()
  private var segmentStartedAt = 0L
  private var recordedMs = 0L
  private var stopped = false
  var isPaused = false
    private set

  /** Called when the recorder fails by itself, such as another app taking the microphone. */
  var onInterrupted: (() -> Unit)? = null

  val uri: String get() = Uri.fromFile(file).toString()

  fun start() {
    try {
      recorder.setAudioSource(MediaRecorder.AudioSource.MIC)
      recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
      recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
      when (options.quality) {
        RecordingQuality.HIGH -> configure(sampleRate = 44_100, channels = 2, bitRate = 128_000)
        RecordingQuality.LOW -> configure(sampleRate = 22_050, channels = 1, bitRate = 32_000)
      }
      recorder.setOutputFile(file.absolutePath)
      recorder.setOnErrorListener { _, _, _ -> onInterrupted?.invoke() }
      recorder.prepare()
      recorder.start()
    } catch (error: Exception) {
      recorder.release()
      file.delete()
      throw IllegalStateException("The recorder didn't start: ${error.message ?: "the microphone may be in use by another app"}.")
    }
    segmentStartedAt = SystemClock.elapsedRealtime()
  }

  fun pause() {
    recorder.pause()
    recordedMs += SystemClock.elapsedRealtime() - segmentStartedAt
    isPaused = true
  }

  fun resume() {
    recorder.resume()
    segmentStartedAt = SystemClock.elapsedRealtime()
    isPaused = false
  }

  val durationMillis: Double
    get() = (recordedMs + if (isPaused || stopped) 0L else SystemClock.elapsedRealtime() - segmentStartedAt).toDouble()

  /** The input level in dBFS, from the peak amplitude since the last read. */
  val metering: Double?
    get() {
      if (!options.isMeteringEnabled || isPaused || stopped) return null
      val amplitude = recorder.maxAmplitude
      return if (amplitude <= 0) -160.0 else 20 * log10(amplitude / 32767.0)
    }

  /** Finishes the file. Throws when nothing was captured, and deletes the empty file. */
  fun stop(): Recording {
    if (!isPaused) recordedMs += SystemClock.elapsedRealtime() - segmentStartedAt
    stopped = true
    try {
      recorder.stop()
    } catch (error: RuntimeException) {
      // MediaRecorder throws when it stops before writing any audio.
      file.delete()
      throw IllegalStateException("Nothing was recorded.")
    } finally {
      recorder.release()
    }
    return Recording(uri, recordedMs.toDouble())
  }

  private fun configure(sampleRate: Int, channels: Int, bitRate: Int) {
    recorder.setAudioSamplingRate(sampleRate)
    recorder.setAudioChannels(channels)
    recorder.setAudioEncodingBitRate(bitRate)
  }
}
