// The host side of `NavStack` / `NavScreen`. NitroHost calls these hooks for
// the two tags. It ports what nitro-ui-navigation's React files do:
// createStackNavigator.tsx (attach the stack to the enclosing controller,
// report native pops), StackScreen.tsx (size the screen to its controller)
// and NativeScreenHost.ts (screen prop setters).
import type { Renderer } from "@effect/ui"
import { processColor, viewPropsSetters, type ListenerSubscription, type ViewSpec } from "nitro-ui-renderer"
import type { ViewController } from "nitro-ui-renderer/hybrids"
import type { NitroNode } from "../NitroHost"
import * as Native from "./NativeNavigation"
import * as LargeTitle from "./LargeTitle"
import { screenTag, stackTag, type ScreenOptions } from "./StackElements"

interface StackState {
  readonly stack: Native.NavigationStack
  attachedTo: ViewController | undefined
  readonly pops: ListenerSubscription
}

interface ScreenState {
  readonly screen: Native.NavigationScreen
  readonly subscriptions: ReadonlyArray<ListenerSubscription>
  largeTitle: boolean
}

export interface Options {
  readonly makeNode: (tag: string, view: ViewSpec) => NitroNode
  readonly rootController: ViewController | undefined
  readonly requestLayout: () => void
}

export const make = ({ makeNode, rootController, requestLayout }: Options) => {
  const stacks = new Map<NitroNode, StackState>()
  const screens = new Map<NitroNode, ScreenState>()

  // StackScreen.tsx: the screen fills its controller's view, which UIKit
  // sizes; the content inside stays clear of the bars by the safe area.
  const sizeScreen = (screen: Native.NavigationScreen, prev: unknown) => {
    const controller = screen.viewController
    const { width, height } = controller.view.getFrame()
    const insets = controller.view.safeAreaInsets
    const layout = {
      position: "absolute",
      top: 0,
      left: 0,
      width,
      height,
      paddingTop: insets.top,
      paddingBottom: insets.bottom,
      paddingLeft: insets.left,
      paddingRight: insets.right
    } as const
    viewPropsSetters.layout?.(screen as ViewSpec, layout as any, prev as any)
    return layout
  }

  const createElement = (tag: string): NitroNode | undefined => {
    if (tag === stackTag) {
      const stack = Native.makeStack()
      const node = makeNode(tag, stack as ViewSpec)
      const pops = stack.addOnPopListener((count) => {
        console.log(`[navdebug] native pop ${count}`)
        // Reads the handler at pop time, so a re-render's new handler wins.
        const events: Renderer.Events | undefined = node.events
        const handler = events?.handlers.pop
        if (handler !== undefined) events!.dispatch("pop", handler, { count })
      })
      stacks.set(node, { stack, attachedTo: undefined, pops })
      return node
    }
    if (tag === screenTag) {
      const screen = Native.makeScreen()
      screen.headerShown = true
      screen.presentation = "card"
      const node = makeNode(tag, screen as ViewSpec)
      let layout = sizeScreen(screen, undefined)
      const resize = () => {
        layout = sizeScreen(screen, layout)
        requestLayout()
      }
      const subscriptions = [
        screen.viewController.addOnSizeChangedListener(resize),
        screen.viewController.addOnSafeAreaInsetsChangedListener(resize)
      ]
      screens.set(node, { screen, subscriptions, largeTitle: false })
      return node
    }
    return undefined
  }

  /** Applies a screen's `options`. Returns false for props it doesn't own. */
  const setProp = (node: NitroNode, name: string, value: unknown, prev: unknown): boolean => {
    const state = screens.get(node)
    if (state === undefined || name !== "options") return false
    const next = (value ?? {}) as ScreenOptions
    const old = (prev ?? {}) as ScreenOptions
    const { screen } = state
    // NativeScreenHost.ts and createStackNavigator.tsx's defaults.
    if (next.title !== old.title) screen.title = next.title
    if (next.headerShown !== old.headerShown) screen.headerShown = next.headerShown ?? true
    if (next.presentation !== old.presentation) screen.presentation = next.presentation ?? "card"
    if (next.headerTintColor !== old.headerTintColor) {
      screen.headerTintColor = next.headerTintColor === undefined ? undefined : processColor(next.headerTintColor)
    }
    if (next.sharedElementId !== old.sharedElementId) screen.sharedElementId = next.sharedElementId
    if (next.sheetAllowedDetents !== old.sheetAllowedDetents) screen.sheetAllowedDetents = next.sheetAllowedDetents
    if (next.sheetInitialDetentIndex !== old.sheetInitialDetentIndex) {
      // Native code only takes numbers, so 'last' is sent as -1.
      screen.sheetInitialDetentIndex = next.sheetInitialDetentIndex === "last" ? -1 : next.sheetInitialDetentIndex
    }
    if (next.sheetGrabberVisible !== old.sheetGrabberVisible) screen.sheetGrabberVisible = next.sheetGrabberVisible
    if (next.sheetCornerRadius !== old.sheetCornerRadius) screen.sheetCornerRadius = next.sheetCornerRadius
    state.largeTitle = next.largeTitle ?? false
    return true
  }

  // The controller a stack embeds in: its nearest screen's, or the window's.
  const enclosingController = (node: NitroNode): ViewController | undefined => {
    for (let at = node.parent; at !== undefined; at = at.parent) {
      const screen = screens.get(at)
      if (screen !== undefined) return screen.screen.viewController
      if (at.tag === "root") return rootController
    }
    return undefined
  }

  /** After each render: attach new stacks, then apply large titles. */
  const commit = () => {
    for (const [node, state] of stacks) {
      if (state.attachedTo !== undefined) continue
      const parent = enclosingController(node)
      if (parent === undefined) continue
      state.stack.attachTo(parent)
      state.attachedTo = parent
    }
    for (const [node, state] of screens) {
      if (node.parent !== undefined) LargeTitle.apply(state.screen.viewController, state.largeTitle)
    }
  }

  const dispose = (node: NitroNode) => {
    const stack = stacks.get(node)
    if (stack !== undefined) {
      stacks.delete(node)
      stack.pops.remove()
      if (stack.attachedTo !== undefined) stack.stack.removeFromParent()
    }
    const screen = screens.get(node)
    if (screen !== undefined) {
      screens.delete(node)
      for (const subscription of screen.subscriptions) subscription.remove()
    }
    for (const child of node.children) dispose(child)
  }

  /** Called when `node` leaves the tree: releases its stacks and screens. */
  const removed = (node: NitroNode) => {
    if (stacks.size > 0 || screens.size > 0) dispose(node)
  }

  return { createElement, setProp, commit, removed }
}
