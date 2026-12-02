/** Returned by the `add…Listener` methods: owns one listener. */
export interface ListenerSubscription {
  /** Removes the listener; location or heading updates stop when it was the last one. */
  remove: () => void
}
