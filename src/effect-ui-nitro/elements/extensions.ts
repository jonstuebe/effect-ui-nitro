// Tags NitroHost hands to an ElementExtension, by tag.
import type { ElementExtension } from "./Extension"
import { listExtension, listRowExtension } from "./List"
import { scrollViewExtension } from "./ScrollView"

export const extensions: Readonly<Record<string, ElementExtension>> = {
  scrollView: scrollViewExtension,
  list: listExtension,
  listRow: listRowExtension
}
