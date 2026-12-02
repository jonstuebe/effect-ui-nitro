import type { LocationCoords } from './LocationCoords'

/** One position fix. */
export interface LocationObject {
  coords: LocationCoords
  /** When the fix was taken, in milliseconds since the epoch. */
  timestamp: number
  /** Whether the system says it came from a simulator or mock provider. */
  mocked: boolean
}
