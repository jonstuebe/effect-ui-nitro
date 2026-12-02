// Host side of `Glass.view(h)` and `Glass.container(h)`: nitro-ui-glass's
// native views, registered with the NitroHost's element registry.
// nitro-ui-glass's `LiquidGlassView` is a React wrapper; its package exports
// neither the native classes nor the registry it fills, so this gets the
// classes the way its generated bindings do (`NitroModules.getHybridClass`)
// and does what its prop setters do. Children go in the glass view like any
// view's.
import { NitroModules } from "nitro-core"
import { processColor, type ColorValue, type ViewSpec } from "nitro-ui-renderer"
import { NitroNode, registerElement } from "../NitroHost"

export const glassTag = "glass"
export const containerTag = "glassContainer"

/** `'clear'` is more see-through than `'regular'`; `'none'` removes the material. */
export type GlassEffect = "regular" | "clear" | "none"
export type GlassColorScheme = "light" | "dark" | "system"

// The native views' props, from nitro-ui-glass's specs (src/specs/*.nitro.ts).
interface NativeGlassView {
  effect: GlassEffect
  interactive: boolean
  tintColor: number | undefined
  colorScheme: GlassColorScheme
  animated: boolean
  /** In seconds; `undefined` uses UIKit's duration. */
  animationDuration: number | undefined
}
interface NativeGlassContainerView {
  spacing: number
}

type HybridClass<T> = new () => T
let glassClass: HybridClass<NativeGlassView> | undefined
let containerClass: HybridClass<NativeGlassContainerView> | undefined
const hybridClass = <T>(name: string): HybridClass<T> =>
  (NitroModules as unknown as { getHybridClass: (name: string) => HybridClass<T> }).getHybridClass(name)

registerElement(glassTag, {
  create: (tag) => {
    glassClass ??= hybridClass<NativeGlassView>("glass.NativeLiquidGlassView")
    const view = new glassClass()
    // Defaults before the first props, which only arrive when set.
    view.effect = "regular"
    view.interactive = false
    view.colorScheme = "system"
    view.animated = true
    return new NitroNode(tag, view as unknown as ViewSpec)
  },
  setProp: (node, name, value) => {
    const view = node.view as unknown as NativeGlassView
    switch (name) {
      case "effect":
        view.effect = (value as GlassEffect | undefined) ?? "regular"
        return true
      case "interactive":
        view.interactive = (value as boolean | undefined) ?? false
        return true
      // Dynamic colors arrive already resolved for the window's scheme.
      case "tintColor":
        view.tintColor = value === undefined ? undefined : processColor(value as ColorValue)
        return true
      case "colorScheme":
        view.colorScheme = (value as GlassColorScheme | undefined) ?? "system"
        return true
      case "animated":
        view.animated = (value as boolean | undefined) ?? true
        return true
      // Milliseconds in, seconds native, as nitro-ui-glass's own setter.
      case "animationDuration":
        view.animationDuration = value === undefined ? undefined : (value as number) / 1000
        return true
    }
    return false
  }
})

registerElement(containerTag, {
  create: (tag) => {
    containerClass ??= hybridClass<NativeGlassContainerView>("glass.NativeLiquidGlassContainerView")
    const view = new containerClass()
    view.spacing = 0
    return new NitroNode(tag, view as unknown as ViewSpec)
  },
  setProp: (node, name, value) => {
    if (name !== "spacing") return false
    ;(node.view as unknown as NativeGlassContainerView).spacing = (value as number | undefined) ?? 0
    return true
  }
})
