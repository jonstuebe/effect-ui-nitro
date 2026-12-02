/**
 * Returned by the `add…Listener` methods: owns one listener, and its sensor
 * runs while any listener does.
 */
export interface ListenerSubscription {
  /** Removes the listener; the sensor stops when it was the last one. */
  remove: () => void
}
