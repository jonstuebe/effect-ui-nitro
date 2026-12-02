package com.margelo.nitro.app.securestore

/**
 * A failure whose message starts with a bracketed code, which the JavaScript
 * side reads to tell failures apart (see SecureStore.nitro.ts).
 */
class SecureStoreException(code: String, message: String, cause: Throwable? = null) :
  Exception("[$code] $message", cause) {
  companion object {
    fun invalidKey() = SecureStoreException(
      "InvalidKey",
      "Keys must not be empty and may only contain letters, digits, \".\", \"-\" and \"_\"."
    )

    fun unavailable(message: String) = SecureStoreException("AuthenticationUnavailable", message)

    fun failed(message: String, cause: Throwable? = null) = SecureStoreException("Failed", message, cause)
  }
}
