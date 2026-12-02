// Compile-time checks for `Color`: dynamic and system colors fit every color
// prop, and non-color props don't accept them. `bunx tsc --noEmit` must pass.
import * as Color from "../effect-ui-nitro/Color"
import * as NitroUi from "../effect-ui-nitro/NitroUi"

const h = NitroUi.tags

// Accepted: fixed colors, dynamic colors and system colors, at any depth.
h.view.style({ background: Color.system.background, borderColor: Color.dynamic("#ddd", "#333") })
h.view.style({ background: "#ffffff" })
h.text.typography({ color: Color.system.secondaryLabel, fontSize: 15 })
h.image.style({ tintColor: Color.system.blue })
h.scrollView.style({ background: Color.system.groupedBackground })
h.list.listProps({ refreshTintColor: Color.system.gray })
Color.dynamic(0xffffffff, "black")

// @ts-expect-error a dynamic color isn't a font size
h.text.typography({ fontSize: Color.system.label })

// @ts-expect-error a dynamic color isn't a font weight
h.text.typography({ fontWeight: Color.system.label })

// @ts-expect-error a dynamic color isn't a corner radius
h.view.style({ cornerRadius: Color.system.fill })

// @ts-expect-error a light/dark pair must be made with Color.dynamic, not written by hand
h.view.style({ background: { light: "#fff", dark: "#000" } })

// @ts-expect-error Color.dynamic takes two colors
Color.dynamic("#fff")

// @ts-expect-error colors are strings or numbers, not booleans
Color.dynamic(true, "#000")

// @ts-expect-error no such system color
void Color.system.purpleish

// @ts-expect-error a dynamic color isn't a layout value
h.view.layout({ padding: Color.system.fill })
