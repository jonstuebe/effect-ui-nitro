/** One barometer reading. */
export interface BarometerReading {
  /** Air pressure, in hectopascals. */
  pressure: number
  /** Metres above or below where the listener started. */
  relativeAltitude: number
  /** Seconds since the device booted, when the sensor measured it. */
  timestamp: number
}
