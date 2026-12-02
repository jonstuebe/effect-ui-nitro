package com.margelo.nitro.app.location

/**
 * A rejection JavaScript turns into a typed error: its message starts with
 * the code in brackets, `[timeout] No fix arrived within 5000 ms.`
 */
internal class LocationException(code: Code, message: String, cause: Throwable? = null) :
  Exception("[${code.value}] $message", cause) {
  enum class Code(val value: String) {
    PERMISSION_DENIED("permission-denied"),
    SERVICES_DISABLED("services-disabled"),
    TIMEOUT("timeout"),
    UNAVAILABLE("unavailable"),
    FAILED("failed")
  }
}
