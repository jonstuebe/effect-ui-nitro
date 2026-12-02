/**
 * Returned by {@linkcode Permissions.addForegroundListener}: owns one listener.
 */
export interface ListenerSubscription {
  /** Removes the listener, so it's no longer called. */
  remove: () => void
}
