package com.margelo.nitro.app.mailcomposer

import androidx.core.content.FileProvider

/**
 * Hands the mail app content:// URIs to the attachments. Its own class, as
 * expo-mail-composer does it, so the manifest can declare it beside the
 * image picker's FileProvider, whose paths only cover its own cache folder.
 */
class MailComposerFileProvider : FileProvider()
