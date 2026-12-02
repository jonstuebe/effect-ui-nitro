package com.margelo.nitro.app.securestore

import android.content.Context
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost
import java.security.GeneralSecurityException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * Encrypted key-value storage, after expo-secure-store: AES-GCM under an
 * Android Keystore key (see SecureStoreVault), not the deprecated
 * EncryptedSharedPreferences.
 *
 * Calls run one at a time on the IO dispatcher, so two writes of one key
 * can't interleave and two authentication prompts never stack.
 */
class HybridSecureStore : HybridSecureStoreSpec() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val lock = Mutex()
  private val vault by lazy { SecureStoreVault(context) }

  // The application's, so the store outlives the Activity.
  private val context: Context
    get() = AndroidHost.context.applicationContext

  override fun getItem(key: String, options: SecureStoreOptions): Promise<String?> = perform(key) {
    vault.get(key, options)
  }

  override fun setItem(key: String, value: String, options: SecureStoreOptions): Promise<Unit> = perform(key) {
    vault.set(key, value, options)
  }

  override fun deleteItem(key: String, options: SecureStoreOptions): Promise<Unit> = perform(key) {
    vault.delete(key, options)
  }

  override fun canUseBiometricAuthentication(): Boolean = SecureStoreAuthenticator.canUseBiometrics(context)

  override fun canUseDeviceCredentialsAuthentication(): Boolean = SecureStoreAuthenticator.canUseDeviceCredentials(context)

  private fun <T> perform(key: String, work: suspend () -> T): Promise<T> {
    if (!KEY_PATTERN.matches(key)) return Promise.rejected(SecureStoreException.invalidKey())
    return Promise.async(scope) {
      lock.withLock {
        try {
          work()
        } catch (error: GeneralSecurityException) {
          throw SecureStoreException.failed(error.message ?: error.javaClass.simpleName, error)
        }
      }
    }
  }

  companion object : HybridSecureStoreSpec.Companion {
    /** Expo's rule: not empty, and only letters, digits, ".", "-" and "_". */
    private val KEY_PATTERN = Regex("^[A-Za-z0-9._-]+$")

    override fun constructor() = HybridSecureStore()
  }
}
