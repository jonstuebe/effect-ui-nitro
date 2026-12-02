package com.margelo.nitro.app.securestore

import android.app.KeyguardManager
import android.content.Context
import android.os.Build
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import com.margelo.nitro.renderer.AndroidHost
import javax.crypto.Cipher
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/**
 * Unlocks a Keystore-backed cipher with BiometricPrompt. A key made with
 * `setUserAuthenticationRequired` only works for the one operation the
 * prompt authorizes, so the cipher goes through the prompt as its CryptoObject.
 */
internal object SecureStoreAuthenticator {
  fun canUseBiometrics(context: Context): Boolean =
    BiometricManager.from(context).canAuthenticate(BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS

  // Before Android 11 a Keystore key can't accept the device credential per use.
  fun canUseDeviceCredentials(context: Context): Boolean =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.R &&
      context.getSystemService(KeyguardManager::class.java).isDeviceSecure

  /** Android won't make an authenticated key the device can't unlock. */
  fun assertCanAuthenticate(context: Context, method: AuthenticationMethod) {
    when (method) {
      AuthenticationMethod.NONE -> Unit
      AuthenticationMethod.BIOMETRY ->
        if (!canUseBiometrics(context)) throw SecureStoreException.unavailable("No strong biometrics are set up on this device.")
      AuthenticationMethod.DEVICECREDENTIALS -> when {
        Build.VERSION.SDK_INT < Build.VERSION_CODES.R ->
          throw SecureStoreException.unavailable("deviceCredentials needs Android 11 or later.")
        !canUseDeviceCredentials(context) ->
          throw SecureStoreException.unavailable("This device has no screen lock set.")
      }
    }
  }

  suspend fun authenticate(cipher: Cipher, method: AuthenticationMethod, title: String?): Cipher =
    withContext(Dispatchers.Main) {
      val activity = try {
        AndroidHost.activity
      } catch (error: IllegalStateException) {
        throw SecureStoreException.failed("There's no screen to show the authentication prompt over.", error)
      }
      suspendCancellableCoroutine { continuation ->
        val callback = object : BiometricPrompt.AuthenticationCallback() {
          override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
            val unlocked = result.cryptoObject?.cipher
            if (unlocked != null) continuation.resume(unlocked)
            else continuation.resumeWithException(SecureStoreException("AuthenticationFailed", "The prompt returned no cipher."))
          }

          // A face or finger that doesn't match isn't final: the prompt lets them retry.
          override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
            val code = when (errorCode) {
              BiometricPrompt.ERROR_USER_CANCELED,
              BiometricPrompt.ERROR_NEGATIVE_BUTTON,
              BiometricPrompt.ERROR_CANCELED -> "AuthenticationCancelled"
              BiometricPrompt.ERROR_NO_BIOMETRICS,
              BiometricPrompt.ERROR_HW_NOT_PRESENT,
              BiometricPrompt.ERROR_HW_UNAVAILABLE,
              BiometricPrompt.ERROR_NO_DEVICE_CREDENTIAL -> "AuthenticationUnavailable"
              else -> "AuthenticationFailed"
            }
            continuation.resumeWithException(SecureStoreException(code, errString.toString()))
          }
        }
        val prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), callback)
        val info = BiometricPrompt.PromptInfo.Builder()
          .setTitle(title ?: "Unlock")
          .apply {
            if (method == AuthenticationMethod.DEVICECREDENTIALS) {
              setAllowedAuthenticators(BIOMETRIC_STRONG or DEVICE_CREDENTIAL)
            } else {
              setAllowedAuthenticators(BIOMETRIC_STRONG)
              setNegativeButtonText("Cancel")
            }
          }
          .build()
        prompt.authenticate(info, BiometricPrompt.CryptoObject(cipher))
        continuation.invokeOnCancellation { prompt.cancelAuthentication() }
      }
    }
}
