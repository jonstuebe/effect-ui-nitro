// Host side of `Camera.view(h)`: the app-local CameraView native view
// (Modules/Camera), registered with the NitroHost's element registry. Mounted
// cameras are kept by id, so the `TakePicture` Command can reach one.
import { CameraView } from "app-camera"
import type { ViewSpec } from "nitro-ui-renderer"
import { NitroNode, registerElement } from "../NitroHost"
import { emit } from "./Extension"

export const tag = "camera"

/** The id a camera has without `.id(...)`, and the one `TakePicture` uses by default. */
export const defaultId = "default"

const mounted = new Map<string, CameraView>()
const ids = new WeakMap<NitroNode, string>()

/** The mounted camera with this id. */
export const find = (id: string): CameraView | undefined => mounted.get(id)

const setId = (node: NitroNode, id: string) => {
  const view = node.view as unknown as CameraView
  const previous = ids.get(node)
  if (previous !== undefined && mounted.get(previous) === view) mounted.delete(previous)
  ids.set(node, id)
  mounted.set(id, view)
}

registerElement(tag, {
  create: (_tag) => {
    const view = new CameraView()
    const node = new NitroNode(tag, view as unknown as ViewSpec)
    // Read the node's handlers at event time, so a re-render's new handler wins.
    view.onReady = () => emit(node, "ready", {})
    view.onError = (error) => emit(node, "mountError", { code: error.code, message: error.message })
    setId(node, defaultId)
    return node
  },
  setProp: (node, name, value) => {
    const view = node.view as unknown as CameraView
    switch (name) {
      case "id":
        setId(node, (value as string | undefined) ?? defaultId)
        return true
      case "facing":
        view.facing = (value as CameraView["facing"] | undefined) ?? "back"
        return true
      case "flash":
        view.flash = (value as CameraView["flash"] | undefined) ?? "off"
        return true
      case "zoom":
        view.zoom = Math.min(Math.max((value as number | undefined) ?? 0, 0), 1)
        return true
    }
    return false
  },
  remove: (node) => {
    const view = node.view as unknown as CameraView
    const id = ids.get(node)
    if (id !== undefined && mounted.get(id) === view) mounted.delete(id)
    ids.delete(node)
    view.onReady = undefined
    view.onError = undefined
  }
})
