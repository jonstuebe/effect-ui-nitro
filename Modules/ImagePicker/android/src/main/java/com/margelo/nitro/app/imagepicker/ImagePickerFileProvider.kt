package com.margelo.nitro.app.imagepicker

import androidx.core.content.FileProvider

/**
 * Hands the camera app a content:// URI to write its photo to. Its own
 * class, as expo-image-picker does it, so the app's manifest can declare it
 * beside any other FileProvider without the two merging.
 */
class ImagePickerFileProvider : FileProvider()
