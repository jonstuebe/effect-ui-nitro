/** Where the device is. Fields the fix doesn't have are left out. */
export interface LocationCoords {
  latitude: number
  longitude: number
  /** Metres above the WGS 84 ellipsoid. */
  altitude?: number
  /** The horizontal radius of uncertainty, in metres. */
  accuracy?: number
  /** The altitude's uncertainty, in metres. */
  altitudeAccuracy?: number
  /** The direction of travel, in degrees clockwise from true north. */
  heading?: number
  /** In metres per second. */
  speed?: number
}
