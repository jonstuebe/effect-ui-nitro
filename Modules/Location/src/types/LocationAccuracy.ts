/**
 * How precise a fix to ask for, after expo-location's `Accuracy`: from
 * `lowest` (about 3 km, the least power) to `best-for-navigation`.
 */
export type LocationAccuracy = 'lowest' | 'low' | 'balanced' | 'high' | 'highest' | 'best-for-navigation'
