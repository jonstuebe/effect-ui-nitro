package com.margelo.nitro.app.securestore

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import java.security.KeyStore
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONException
import org.json.JSONObject

/**
 * Values encrypted with AES-256-GCM under an Android Keystore key, kept as
 * JSON in a private SharedPreferences file. This is expo-secure-store's
 * scheme: one Keystore key per keychain service and authentication method,
 * entries named `<keychainService>-<key>`, and a fresh IV per write.
 *
 * The Keystore key never leaves secure hardware where the device has it;
 * SharedPreferences only ever holds ciphertext.
 */
internal class SecureStoreVault(private val context: Context) {
  private val preferences = context.getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE)
  private val keyStore = KeyStore.getInstance(KEYSTORE).apply { load(null) }

  suspend fun get(key: String, options: SecureStoreOptions): String? {
    val service = options.keychainService ?: DEFAULT_SERVICE
    val name = entryName(service, key)
    val stored = preferences.getString(name, null) ?: return null
    val item = try {
      JSONObject(stored)
    } catch (error: JSONException) {
      throw SecureStoreException.failed("The stored entry for \"$key\" is corrupt.", error)
    }
    val method = AuthenticationMethod.fromString(item.optString(METHOD, "none")) ?: AuthenticationMethod.NONE

    // Restored from a backup, or left from before a reinstall: the Keystore
    // key that encrypted it is gone, so it can never be read.
    val secretKey = keyStore.getKey(alias(service, method), null) as? SecretKey ?: run {
      Log.w(TAG, "No Keystore key for \"$key\"; removing the entry.")
      remove(name)
      return null
    }
    val cipher = Cipher.getInstance(TRANSFORMATION)
    try {
      cipher.init(
        Cipher.DECRYPT_MODE,
        secretKey,
        GCMParameterSpec(item.getInt(TAG_LENGTH), Base64.decode(item.getString(IV), Base64.DEFAULT))
      )
    } catch (error: KeyPermanentlyInvalidatedException) {
      // The enrolled biometrics or the screen lock changed. As in Expo, it reads as missing.
      Log.w(TAG, "The Keystore key for \"$key\" was invalidated.")
      return null
    }
    val unlocked =
      if (method == AuthenticationMethod.NONE) cipher
      else SecureStoreAuthenticator.authenticate(cipher, method, options.authenticationPrompt)
    return try {
      String(unlocked.doFinal(Base64.decode(item.getString(CIPHERTEXT), Base64.DEFAULT)), Charsets.UTF_8)
    } catch (error: AEADBadTagException) {
      // Encrypted with an earlier key of the same alias (the app was reinstalled).
      Log.w(TAG, "The entry for \"$key\" doesn't match its Keystore key; removing it.")
      remove(name)
      null
    }
  }

  suspend fun set(key: String, value: String, options: SecureStoreOptions) {
    val service = options.keychainService ?: DEFAULT_SERVICE
    val method = options.requireAuthentication ?: AuthenticationMethod.NONE
    SecureStoreAuthenticator.assertCanAuthenticate(context, method)

    val alias = alias(service, method)
    val cipher = Cipher.getInstance(TRANSFORMATION)
    try {
      cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey(alias, method))
    } catch (error: KeyPermanentlyInvalidatedException) {
      // The old key can't be used again. Entries under it are unreadable
      // anyway, so drop them with it and start a new key.
      Log.w(TAG, "The Keystore key $alias was invalidated; replacing it.")
      keyStore.deleteEntry(alias)
      removeEntries(service, method)
      cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey(alias, method))
    }
    val unlocked =
      if (method == AuthenticationMethod.NONE) cipher
      else SecureStoreAuthenticator.authenticate(cipher, method, options.authenticationPrompt)
    val ciphertext = unlocked.doFinal(value.toByteArray(Charsets.UTF_8))
    val spec = unlocked.parameters.getParameterSpec(GCMParameterSpec::class.java)

    val item = JSONObject()
      .put(SCHEME, "aes")
      .put(CIPHERTEXT, Base64.encodeToString(ciphertext, Base64.NO_WRAP))
      .put(IV, Base64.encodeToString(spec.iv, Base64.NO_WRAP))
      .put(TAG_LENGTH, spec.tLen)
      .put(SERVICE, service)
      .put(METHOD, method.stringValue)
    if (!preferences.edit().putString(entryName(service, key), item.toString()).commit()) {
      throw SecureStoreException.failed("Couldn't write the entry to disk. The device may be out of space.")
    }
  }

  fun delete(key: String, options: SecureStoreOptions) {
    remove(entryName(options.keychainService ?: DEFAULT_SERVICE, key))
  }

  private fun remove(name: String) {
    if (!preferences.edit().remove(name).commit()) {
      throw SecureStoreException.failed("Couldn't delete the entry from disk.")
    }
  }

  private fun removeEntries(service: String, method: AuthenticationMethod) {
    val stale = preferences.all.mapNotNull { (name, value) ->
      val item = (value as? String)?.let { runCatching { JSONObject(it) }.getOrNull() } ?: return@mapNotNull null
      name.takeIf { item.optString(SERVICE) == service && item.optString(METHOD, "none") == method.stringValue }
    }
    if (stale.isEmpty()) return
    val editor = preferences.edit()
    stale.forEach(editor::remove)
    editor.commit()
  }

  private fun getOrCreateKey(alias: String, method: AuthenticationMethod): SecretKey {
    (keyStore.getKey(alias, null) as? SecretKey)?.let { return it }
    val authenticated = method != AuthenticationMethod.NONE
    val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setKeySize(256)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setUserAuthenticationRequired(authenticated)
      .apply {
        // A timeout of 0: every use needs its own prompt. Before Android 11
        // that's the default, and only biometrics can unlock the key.
        if (authenticated && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          val types =
            if (method == AuthenticationMethod.DEVICECREDENTIALS) {
              KeyProperties.AUTH_BIOMETRIC_STRONG or KeyProperties.AUTH_DEVICE_CREDENTIAL
            } else {
              KeyProperties.AUTH_BIOMETRIC_STRONG
            }
          setUserAuthenticationParameters(0, types)
        }
      }
      .build()
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE).run {
      init(spec)
      generateKey()
    }
  }

  private fun entryName(service: String, key: String) = "$service-$key"

  private fun alias(service: String, method: AuthenticationMethod): String {
    val suffix = when (method) {
      AuthenticationMethod.NONE -> "keystoreUnauthenticated"
      AuthenticationMethod.BIOMETRY -> "keystoreAuthenticated"
      AuthenticationMethod.DEVICECREDENTIALS -> "keystoreDeviceCredentials"
    }
    return "$TRANSFORMATION:$service:$suffix"
  }

  private companion object {
    const val TAG = "SecureStore"
    const val KEYSTORE = "AndroidKeyStore"
    const val PREFERENCES_NAME = "SecureStore"
    const val DEFAULT_SERVICE = "app"
    const val TRANSFORMATION = "AES/GCM/NoPadding"
    const val SCHEME = "scheme"
    const val CIPHERTEXT = "ct"
    const val IV = "iv"
    const val TAG_LENGTH = "tlen"
    const val SERVICE = "keystoreAlias"
    const val METHOD = "requireAuthentication"
  }
}
