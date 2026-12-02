// Host side of `Video.view(h)`: the app-local VideoView native view
// (Modules/Video), registered with the NitroHost's element registry. Mounted
// videos are kept by id, so the `Seek` Command can reach one.
import { VideoView } from "app-video"
import type { ViewSpec } from "nitro-ui-renderer"
import { NitroNode, registerElement } from "../NitroHost"
import { emit, isMounted } from "./Extension"

export const tag = "video"

/** The id a video has without `.id(...)`, and the one `Seek` uses by default. */
export const defaultId = "default"

/** Seconds between `timeUpdate` events without `.timeUpdateInterval(...)`. */
export const defaultTimeUpdateInterval = 1

const mounted = new Map<string, NitroNode>()
const ids = new WeakMap<NitroNode, string>()
// The interval asked for; native only ticks while a `timeUpdate` handler listens.
const intervals = new WeakMap<NitroNode, number>()

/**
 * The mounted video with this id. The host only tells the root of a removed
 * subtree, so a video removed with its parent is caught here.
 */
export const find = (id: string): VideoView | undefined => {
  const node = mounted.get(id)
  if (node === undefined || !isMounted(node)) return undefined
  return node.view as unknown as VideoView
}

const setId = (node: NitroNode, id: string) => {
  const previous = ids.get(node)
  if (previous !== undefined && mounted.get(previous) === node) mounted.delete(previous)
  ids.set(node, id)
  mounted.set(id, node)
}

const applyInterval = (node: NitroNode) => {
  const view = node.view as unknown as VideoView
  const listening = node.events?.handlers.timeUpdate !== undefined
  view.timeUpdateInterval = listening ? (intervals.get(node) ?? defaultTimeUpdateInterval) : 0
}

registerElement(tag, {
  create: (_tag) => {
    const view = new VideoView()
    const node = new NitroNode(tag, view as unknown as ViewSpec)
    // Defaults before the first props, which only arrive when set.
    view.playing = false
    view.muted = false
    view.loop = false
    view.nativeControls = true
    view.contentFit = "contain"
    view.timeUpdateInterval = 0
    // Read the node's handlers at event time, so a re-render's new handler wins.
    view.onStatusChange = (status) => emit(node, "statusChange", { status })
    view.onError = (message) => emit(node, "statusChange", { status: "error", error: { message } })
    view.onPlayingChange = (isPlaying) => emit(node, "playingChange", { isPlaying })
    view.onTimeUpdate = ({ currentTime, duration, bufferedPosition }) =>
      emit(node, "timeUpdate", { currentTime, duration, bufferedPosition })
    view.onPlayToEnd = () => emit(node, "playToEnd", {})
    setId(node, defaultId)
    return node
  },
  setProp: (node, name, value) => {
    const view = node.view as unknown as VideoView
    switch (name) {
      case "id":
        setId(node, (value as string | undefined) ?? defaultId)
        return true
      case "source":
        view.source = value as string | undefined
        return true
      case "playing":
        view.playing = (value as boolean | undefined) ?? false
        return true
      case "muted":
        view.muted = (value as boolean | undefined) ?? false
        return true
      case "loop":
        view.loop = (value as boolean | undefined) ?? false
        return true
      case "nativeControls":
        view.nativeControls = (value as boolean | undefined) ?? true
        return true
      case "contentFit":
        view.contentFit = (value as VideoView["contentFit"] | undefined) ?? "contain"
        return true
      case "timeUpdateInterval":
        intervals.set(node, Math.max((value as number | undefined) ?? defaultTimeUpdateInterval, 0))
        applyInterval(node)
        return true
    }
    return false
  },
  setEvents: (node) => applyInterval(node),
  remove: (node) => {
    const view = node.view as unknown as VideoView
    const id = ids.get(node)
    if (id !== undefined && mounted.get(id) === node) mounted.delete(id)
    ids.delete(node)
    view.onStatusChange = undefined
    view.onError = undefined
    view.onPlayingChange = undefined
    view.onTimeUpdate = undefined
    view.onPlayToEnd = undefined
  }
})
