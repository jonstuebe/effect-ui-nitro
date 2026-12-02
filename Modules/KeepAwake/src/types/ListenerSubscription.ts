/**
 * Returned by {@linkcode KeepAwake.addChangeListener}: owns one listener.
 */
export interface ListenerSubscription {
  /** Removes the listener, so it receives no further changes. */
  remove: () => void
}
