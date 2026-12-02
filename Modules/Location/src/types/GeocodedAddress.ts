/** A reverse-geocoded address. Fields the geocoder doesn't know are left out. */
export interface GeocodedAddress {
  name?: string
  streetNumber?: string
  street?: string
  /** A neighbourhood or borough. */
  district?: string
  city?: string
  /** A county. */
  subregion?: string
  /** A state or province. */
  region?: string
  postalCode?: string
  country?: string
  isoCountryCode?: string
  /** An IANA time zone, such as `America/Phoenix` (iOS only). */
  timezone?: string
  /** The whole address on one line. */
  formattedAddress?: string
}
