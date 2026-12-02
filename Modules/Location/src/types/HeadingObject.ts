/** Which way the top of the device points. */
export interface HeadingObject {
  /** Degrees clockwise from true north; left out until the device has a location. */
  trueHeading?: number
  /** Degrees clockwise from magnetic north. */
  magHeading: number
  /** 3 is high, 2 medium, 1 low and 0 unreliable (Android's sensor accuracy scale). */
  accuracy: number
}
