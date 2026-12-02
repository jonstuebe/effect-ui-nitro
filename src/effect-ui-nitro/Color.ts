// Colors that follow light and dark mode, resolved by the host.
//
// nitro-ui colors are fixed RGBA values. On the web, CSS's
// `prefers-color-scheme` and `light-dark()` adapt colors without the app's
// model knowing; this module is that layer for nitro-ui. A `Color` is either a
// fixed nitro-ui `ColorValue` or a `DynamicColor` with a light and a dark
// value. Wherever a prop takes a color, it takes either. The host resolves
// every `DynamicColor` against the window's current scheme before nitro-ui's
// setters see it, and repaints those props when the scheme changes.
//
// ```ts
// h.view.style({ background: Color.system.secondaryBackground })
// h.text.typography({ color: Color.dynamic("#1d1d1f", "#f5f5f7") })
// ```
//
// For anything that isn't a color (a different image, layout or blur in dark
// mode), subscribe with `NitroEnvironment.onColorScheme` and keep the scheme
// in the model.
import { type ColorSchemeName, type ColorValue, processColor } from "nitro-ui-renderer"

export type { ColorSchemeName, ColorValue }

const DynamicTypeId: unique symbol = Symbol.for("effect-ui-nitro/Color/Dynamic")

/** A color with one value in light mode and another in dark mode. */
export interface DynamicColor {
  readonly [DynamicTypeId]: true
  readonly light: ColorValue
  readonly dark: ColorValue
}

/** What a color prop takes: a fixed nitro-ui color, or a light/dark pair. */
export type Color = ColorValue | DynamicColor

/**
 * A color that is `light` in light mode and `dark` in dark mode. Both are
 * checked when the color is made, so a typo throws here, not at draw time.
 */
export const dynamic = (light: ColorValue, dark: ColorValue): DynamicColor => {
  processColor(light)
  processColor(dark)
  return { [DynamicTypeId]: true, light, dark }
}

export const isDynamic = (u: unknown): u is DynamicColor =>
  typeof u === "object" && u !== null && (u as Record<PropertyKey, unknown>)[DynamicTypeId] === true

/**
 * UIKit's semantic system colors (iOS 26, default contrast), as light/dark
 * pairs. Use these for the app's chrome so it matches native screens.
 */
export const system = {
  /** `systemBackground`: a plain screen. */
  background: dynamic("#ffffff", "#000000"),
  /**
   * `systemBackground` as UIKit draws it in a sheet or popover (the elevated
   * level). Our colors resolve in JS, so the host can't detect the elevation.
   */
  elevatedBackground: dynamic("#ffffff", "#1c1c1e"),
  /** `secondarySystemBackground`: a card or field on `background`. */
  secondaryBackground: dynamic("#f2f2f7", "#1c1c1e"),
  /** `tertiarySystemBackground`: content on `secondaryBackground`. */
  tertiaryBackground: dynamic("#ffffff", "#2c2c2e"),
  /** `systemGroupedBackground`: a grouped list's screen. */
  groupedBackground: dynamic("#f2f2f7", "#000000"),
  /** `secondarySystemGroupedBackground`: a row in a grouped list. */
  secondaryGroupedBackground: dynamic("#ffffff", "#1c1c1e"),
  /** `label`: primary text. */
  label: dynamic("#000000", "#ffffff"),
  /** `secondaryLabel`: subtitles and captions. */
  secondaryLabel: dynamic("rgba(60, 60, 67, 0.6)", "rgba(235, 235, 245, 0.6)"),
  /** `tertiaryLabel`: placeholder-strength text. */
  tertiaryLabel: dynamic("rgba(60, 60, 67, 0.3)", "rgba(235, 235, 245, 0.3)"),
  /** `separator`: hairlines between rows. */
  separator: dynamic("rgba(60, 60, 67, 0.29)", "rgba(84, 84, 88, 0.6)"),
  /** `secondarySystemFill`: a button or control's fill. */
  fill: dynamic("rgba(120, 120, 128, 0.16)", "rgba(120, 120, 128, 0.32)"),
  /** `systemGray3`: disclosure chevrons. */
  chevron: dynamic("#c7c7cc", "#48484a"),
  /** `systemGray`. */
  gray: dynamic("#8e8e93", "#8e8e93"),
  /** `systemBlue`: the default tint. */
  blue: dynamic("#007aff", "#0a84ff"),
  /** `systemRed`. */
  red: dynamic("#ff3b30", "#ff453a"),
  /** `systemGreen`. */
  green: dynamic("#34c759", "#30d158")
} as const

/** The fixed nitro-ui color `color` is in `scheme`. */
export const resolve = (color: Color, scheme: ColorSchemeName): ColorValue =>
  isDynamic(color) ? (scheme === "dark" ? color.dark : color.light) : color

const isPlainObject = (u: unknown): u is Record<string, unknown> => {
  if (typeof u !== "object" || u === null) return false
  const proto = Object.getPrototypeOf(u)
  return proto === Object.prototype || proto === null
}

/** The result of resolving a prop value: the value native gets, and whether it had any `DynamicColor`. */
export interface Resolved {
  readonly value: unknown
  readonly dynamic: boolean
}

/**
 * Replaces every `DynamicColor` in a prop value (plain objects and arrays,
 * a few levels deep) with its color in `scheme`. Values without one come
 * back as the same reference, so nitro-ui's setters still see them unchanged.
 * Native objects, such as an image loader, are left alone.
 */
export const resolveDeep = (value: unknown, scheme: ColorSchemeName, depth = 4): Resolved => {
  if (isDynamic(value)) return { value: resolve(value, scheme), dynamic: true }
  if (depth === 0) return { value, dynamic: false }
  if (Array.isArray(value)) {
    let dynamic = false
    let out: Array<unknown> | undefined
    value.forEach((item, i) => {
      const r = resolveDeep(item, scheme, depth - 1)
      if (!r.dynamic) return
      dynamic = true
      out ??= value.slice()
      out[i] = r.value
    })
    return { value: out ?? value, dynamic }
  }
  if (isPlainObject(value)) {
    let dynamic = false
    let out: Record<string, unknown> | undefined
    for (const key of Object.keys(value)) {
      const r = resolveDeep(value[key], scheme, depth - 1)
      if (!r.dynamic) continue
      dynamic = true
      out ??= { ...value }
      out[key] = r.value
    }
    return { value: out ?? value, dynamic }
  }
  return { value, dynamic: false }
}

// A field typed exactly as nitro-ui's `ColorValue` (number | string), maybe optional.
type IsColorField<T> = [NonNullable<T>] extends [ColorValue]
  ? [ColorValue] extends [NonNullable<T>] ? true : false
  : false

/**
 * `T` with every nitro-ui color field widened to `Color`, at any depth. Only
 * fields typed exactly `ColorValue` change, so a `number` size or a string
 * union such as `fontWeight` keeps its own type.
 */
export type Themed<T> = T extends (...args: ReadonlyArray<any>) => any ? T
  : T extends ReadonlyArray<infer E> ? ReadonlyArray<Themed<E>>
  : T extends object ? {
      [K in keyof T]: IsColorField<T[K]> extends true ? Color | Extract<T[K], undefined> : Themed<T[K]>
    }
  : T
