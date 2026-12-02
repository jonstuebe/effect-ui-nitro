package com.margelo.nitro.app.biometrics

import android.app.KeyguardManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost

/**
 * Biometric authentication with androidx `BiometricPrompt`, ported from
 * expo-local-authentication. Calls arrive on the main Looper, and the
 * prompt's callbacks run there too, so the state below needs no locking.
 */
class HybridBiometrics : HybridBiometricsSpec() {
  /** The open prompt's call. Callbacks for any other call arrive late and are dropped. */
  private var pending: Call? = null

  private class Call(val promise: Promise<AuthenticateResult>, val options: AuthenticateOptions) {
    var prompt: BiometricPrompt? = null
    var credentialLauncher: ActivityResultLauncher<android.content.Intent>? = null
    var retriedWithDeviceCredential = false
  }

  private val context: Context
    get() = AndroidHost.context.applicationContext
  private val biometricManager get() = BiometricManager.from(context)
  private val keyguardManager get() = context.getSystemService(KeyguardManager::class.java)

  override fun hasHardware(): Boolean =
    biometricManager.canAuthenticate(BIOMETRIC_WEAK) != BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE

  override fun isEnrolled(): Boolean =
    biometricManager.canAuthenticate(BIOMETRIC_WEAK) == BiometricManager.BIOMETRIC_SUCCESS

  override fun supportedAuthenticationTypes(): Array<AuthenticationType> {
    if (!hasHardware()) return emptyArray()
    val packages = context.packageManager
    fun has(feature: String) = packages.hasSystemFeature(feature)
    return buildSet {
      if (has(PackageManager.FEATURE_FINGERPRINT)) add(AuthenticationType.FINGERPRINT)
      if (has("android.hardware.biometrics.face") || has("com.samsung.android.bio.face")) add(AuthenticationType.FACIALRECOGNITION)
      if (has("android.hardware.biometrics.iris")) add(AuthenticationType.IRIS)
    }.toTypedArray()
  }

  override fun getEnrolledLevel(): SecurityLevel = when {
    biometricManager.canAuthenticate(BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS -> SecurityLevel.BIOMETRICSTRONG
    biometricManager.canAuthenticate(BIOMETRIC_WEAK) == BiometricManager.BIOMETRIC_SUCCESS -> SecurityLevel.BIOMETRICWEAK
    keyguardManager.isDeviceSecure -> SecurityLevel.SECRET
    else -> SecurityLevel.NONE
  }

  override fun authenticate(options: AuthenticateOptions): Promise<AuthenticateResult> {
    // AndroidX won't show a second prompt while the first one's fragment is still attached.
    if (pending != null) return Promise.resolved(failure(AuthenticationError.APPCANCEL, "Another authentication prompt is already open."))
    val biometricsOnly = options.disableDeviceFallback ?: false
    // Biometrics can't be enrolled without a screen lock, so this covers both.
    if (!keyguardManager.isDeviceSecure) {
      return Promise.resolved(
        if (biometricsOnly) failure(AuthenticationError.NOTENROLLED, "No biometrics are enrolled on this device.")
        else failure(AuthenticationError.PASSCODENOTSET, "This device has no screen lock set.")
      )
    }
    val activity = try {
      AndroidHost.activity
    } catch (error: IllegalStateException) {
      return Promise.rejected(IllegalStateException("There's no screen to show the authentication prompt over.", error))
    }
    val call = Call(Promise(), options)
    pending = call
    showPrompt(activity, call)
    return call.promise
  }

  override fun cancelAuthenticate() {
    val call = pending ?: return
    finish(call, failure(AuthenticationError.APPCANCEL, "The app cancelled authentication."))
    call.prompt?.cancelAuthentication()
    // The screen lock confirmation can't be closed from here; its result is dropped.
    call.credentialLauncher?.unregister()
  }

  private fun showPrompt(activity: FragmentActivity, call: Call) {
    val options = call.options
    val biometricsOnly = options.disableDeviceFallback ?: false
    val strong = options.biometricsSecurityLevel == BiometricsSecurityLevel.STRONG
    // `BIOMETRIC_STRONG or DEVICE_CREDENTIAL` throws on Android 9 and 10. As
    // Expo does, accept strong biometrics only, and make the negative button
    // open the screen lock confirmation instead.
    val credentialButton = !biometricsOnly && strong &&
      Build.VERSION.SDK_INT in Build.VERSION_CODES.P..Build.VERSION_CODES.Q
    val biometrics = if (strong) BIOMETRIC_STRONG else BIOMETRIC_WEAK
    val authenticators = if (biometricsOnly || credentialButton) biometrics else biometrics or DEVICE_CREDENTIAL

    val info = BiometricPrompt.PromptInfo.Builder()
      .setTitle(options.promptMessage?.takeIf { it.isNotEmpty() } ?: "Authenticate")
      .setAllowedAuthenticators(authenticators)
      .setConfirmationRequired(options.requireConfirmation ?: true)
      .apply {
        // The prompt needs a negative button exactly when it can't offer the device credential.
        when {
          credentialButton -> setNegativeButtonText(options.fallbackLabel?.takeIf { it.isNotEmpty() } ?: "Use screen lock")
          biometricsOnly -> setNegativeButtonText(options.cancelLabel?.takeIf { it.isNotEmpty() } ?: "Cancel")
        }
      }
      .build()

    val callback = object : BiometricPrompt.AuthenticationCallback() {
      override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
        finish(call, AuthenticateResult(true, null, null))
      }

      // A face or finger that doesn't match isn't final: the prompt lets them retry.
      override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
        if (pending !== call) return
        if (!biometricsOnly && !call.retriedWithDeviceCredential &&
          shouldFallBackToDeviceCredential(errorCode, credentialButton)
        ) {
          call.retriedWithDeviceCredential = true
          promptDeviceCredential(activity, call)
          return
        }
        finish(call, failure(errorFor(errorCode), errString.toString()))
      }
    }
    val prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), callback)
    call.prompt = prompt
    prompt.authenticate(info)
  }

  /** The device credential alone, after the biometric prompt couldn't take it. */
  private fun promptDeviceCredential(activity: FragmentActivity, call: Call) {
    val title = call.options.promptMessage?.takeIf { it.isNotEmpty() } ?: "Authenticate"
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val callback = object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
          finish(call, AuthenticateResult(true, null, null))
        }

        override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
          finish(call, failure(errorFor(errorCode), errString.toString()))
        }
      }
      val prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), callback)
      call.prompt = prompt
      prompt.authenticate(
        BiometricPrompt.PromptInfo.Builder().setTitle(title).setAllowedAuthenticators(DEVICE_CREDENTIAL).build()
      )
      return
    }
    // Before Android 11, BiometricPrompt can't take the device credential on
    // its own; the keyguard's confirmation screen does.
    @Suppress("DEPRECATION")
    val intent = keyguardManager.createConfirmDeviceCredentialIntent(title, null)
      ?: return finish(call, failure(AuthenticationError.PASSCODENOTSET, "This device has no screen lock set."))
    val launcher = activity.activityResultRegistry.register(
      "app.biometrics.deviceCredential",
      ActivityResultContracts.StartActivityForResult()
    ) { result ->
      call.credentialLauncher?.unregister()
      if (result.resultCode == android.app.Activity.RESULT_OK) finish(call, AuthenticateResult(true, null, null))
      else finish(call, failure(AuthenticationError.USERCANCEL, "The screen lock confirmation was closed."))
    }
    call.credentialLauncher = launcher
    launcher.launch(intent)
  }

  /** Settles `call` once; later callbacks for it are dropped. */
  private fun finish(call: Call, result: AuthenticateResult) {
    if (pending !== call) return
    pending = null
    call.promise.resolve(result)
  }

  private fun failure(error: AuthenticationError, message: String?) = AuthenticateResult(false, error, message)

  private fun shouldFallBackToDeviceCredential(errorCode: Int, credentialButton: Boolean): Boolean = when (errorCode) {
    // No usable biometric: go straight to the device credential, which the person allowed.
    BiometricPrompt.ERROR_HW_NOT_PRESENT,
    BiometricPrompt.ERROR_HW_UNAVAILABLE,
    BiometricPrompt.ERROR_NO_BIOMETRICS,
    BiometricPrompt.ERROR_UNABLE_TO_PROCESS,
    BiometricPrompt.ERROR_NO_SPACE -> true
    // The "Use screen lock" button, and lockouts, which the system answers the same way.
    BiometricPrompt.ERROR_NEGATIVE_BUTTON,
    BiometricPrompt.ERROR_LOCKOUT,
    BiometricPrompt.ERROR_LOCKOUT_PERMANENT -> credentialButton
    else -> false
  }

  private fun errorFor(code: Int): AuthenticationError = when (code) {
    BiometricPrompt.ERROR_USER_CANCELED, BiometricPrompt.ERROR_NEGATIVE_BUTTON -> AuthenticationError.USERCANCEL
    // The system took the sensor away, as when the app goes to the background.
    BiometricPrompt.ERROR_CANCELED -> AuthenticationError.SYSTEMCANCEL
    BiometricPrompt.ERROR_HW_NOT_PRESENT, BiometricPrompt.ERROR_HW_UNAVAILABLE -> AuthenticationError.NOTAVAILABLE
    BiometricPrompt.ERROR_NO_BIOMETRICS -> AuthenticationError.NOTENROLLED
    BiometricPrompt.ERROR_NO_DEVICE_CREDENTIAL -> AuthenticationError.PASSCODENOTSET
    BiometricPrompt.ERROR_LOCKOUT, BiometricPrompt.ERROR_LOCKOUT_PERMANENT -> AuthenticationError.LOCKOUT
    BiometricPrompt.ERROR_TIMEOUT -> AuthenticationError.TIMEOUT
    BiometricPrompt.ERROR_UNABLE_TO_PROCESS -> AuthenticationError.UNABLETOPROCESS
    BiometricPrompt.ERROR_NO_SPACE -> AuthenticationError.NOSPACE
    else -> AuthenticationError.UNKNOWN
  }

  companion object : HybridBiometricsSpec.Companion {
    override fun constructor() = HybridBiometrics()
  }
}
