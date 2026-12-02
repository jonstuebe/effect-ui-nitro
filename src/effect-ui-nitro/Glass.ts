// Liquid Glass, from nitro-ui-glass (not part of nitro-ui core): Apple's
// glass material behind a view's children, on iOS 26 and later. On Android
// and older iOS the views render as plain views, so give them a fallback
// background when `isSupported` is false.
//
//   Glass.view(h).interactive(true).style({ cornerRadius: 24 }).layout({ padding: 20 })
//     .children(h.text.children("On glass"))
//
// Several glass views inside `Glass.container(h).spacing(n)` render as one
// material: views closer than `spacing` merge into one shape.
import { isLiquidGlassSupported } from "nitro-ui-glass"
import { containerTag, type GlassColorScheme, type GlassEffect, glassTag } from "./elements/GlassHost"
import type { Themed } from "./Color"
import * as NitroUi from "./NitroUi"

export type { GlassColorScheme, GlassEffect } from "./elements/GlassHost"

/** Whether this device draws the material: iOS 26 and later, unless the app opts out of the new design. */
export const isSupported: boolean = isLiquidGlassSupported

/** `Glass.view(h)`: a view with the glass material behind its children. */
export class GlassElement<
  out Msg,
  out R = never
> extends NitroUi.ViewElement<Msg, R, NitroUi.Events, typeof glassTag> {
  declare readonly "~With"?: GlassElement<Msg, R | this["~Add"]>

  /** Defaults to `regular`. `clear` is more see-through; `none` removes the material. */
  effect(effect: GlassEffect): this {
    return this.prop("effect", effect)
  }

  /** The glass grows and shimmers when touched. Defaults to `false`. */
  interactive(interactive: boolean): this {
    return this.prop("interactive", interactive)
  }

  /** Tints the glass. A `Color.dynamic` tint follows the color scheme. */
  tintColor(color: Themed<NitroUi.Style>["background"]): this {
    return this.prop("tintColor", color)
  }

  /** Defaults to `system`. */
  colorScheme(scheme: GlassColorScheme): this {
    return this.prop("colorScheme", scheme)
  }

  /** Animate changes to the glass. Defaults to `true`. */
  animated(animated: boolean): this {
    return this.prop("animated", animated)
  }

  /** In milliseconds. Defaults to UIKit's duration. */
  animationDuration(ms: number): this {
    return this.prop("animationDuration", ms)
  }
}

/** `Glass.container(h)`: renders the glass views inside it as one material. */
export class GlassContainerElement<
  out Msg,
  out R = never
> extends NitroUi.ViewElement<Msg, R, NitroUi.Events, typeof containerTag> {
  declare readonly "~With"?: GlassContainerElement<Msg, R | this["~Add"]>

  /** How close glass views get before they merge into one shape. Defaults to 0. */
  spacing(spacing: number): this {
    return this.prop("spacing", spacing)
  }
}

export const view = <Msg>(_h: NitroUi.H<Msg>): GlassElement<Msg> => new GlassElement<Msg>(glassTag)

export const container = <Msg>(_h: NitroUi.H<Msg>): GlassContainerElement<Msg> =>
  new GlassContainerElement<Msg>(containerTag)
