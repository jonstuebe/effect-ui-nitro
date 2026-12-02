// Misuses of the stack navigator that must fail tsc. `bunx tsc --noEmit`
// accepts this file only while every `@ts-expect-error` line is an error.
import { UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Stack from "../effect-ui-nitro/navigation/Stack"
import { NavScreen, NavStack } from "../effect-ui-nitro/navigation/StackElements"
import type * as NitroUi from "../effect-ui-nitro/NitroUi"

const Route = UiSchema.TaggedEnum({
  List: {},
  Detail: { id: Schema.Number, name: Schema.String }
})
type Route = typeof Route.Type

const OtherRoute = UiSchema.TaggedEnum({ Settings: {} })

const Msg = UiSchema.TaggedEnum({ WentBack: { count: Schema.Number }, Other: {} })
type Msg = typeof Msg.Type

declare const h: NitroUi.H<Msg>
const stack: Stack.Stack<Route> = Stack.make(Route.List())

// ---------------------------------------------------------------------------
// Well-typed uses compile.
// ---------------------------------------------------------------------------
Stack.push(stack, Route.Detail({ id: 1, name: "Apples" }))
Stack.replace(stack, Route.List())
Stack.pop(stack, 2)
Stack.popToRoot(stack)
const ModelSchema = Schema.Struct({ stack: Stack.schema(Route) })
const model: typeof ModelSchema.Type = { stack }
Stack.view(h, model.stack, {
  onPop: (count) => Msg.WentBack({ count }),
  screen: (screen, route) =>
    Route.match(route, {
      List: () => screen.options({ title: "List", largeTitle: true }).children(h.view),
      Detail: ({ name }) => screen.options({ title: name, presentation: "modal", headerTintColor: "#ff0000" })
    })
})
NavStack(h).on("pop", ({ count }) => Msg.WentBack({ count }))

// ---------------------------------------------------------------------------
// Routes and params.
// ---------------------------------------------------------------------------

// @ts-expect-error a param of the wrong type
Stack.push(stack, Route.Detail({ id: "1", name: "Apples" }))

// @ts-expect-error a missing param
Stack.push(stack, Route.Detail({ id: 1 }))

// @ts-expect-error an extra param
Stack.push(stack, Route.Detail({ id: 1, name: "Apples", color: "red" }))

// @ts-expect-error a route that doesn't exist
Stack.push(stack, Route.Settings())

// @ts-expect-error a hand-written route that isn't in the union
Stack.push(stack, { _tag: "Settings" })

// @ts-expect-error a hand-written Detail without its params
Stack.push(stack, { _tag: "Detail" })

// @ts-expect-error a route of another navigator's union
Stack.push(stack, OtherRoute.Settings())

// @ts-expect-error replace checks the route too
Stack.replace(stack, Route.Detail({ id: 1, name: 2 }))

// @ts-expect-error the model's stack only holds its own routes
const wrongModel: typeof ModelSchema.Type = { stack: Stack.make(OtherRoute.Settings()) }

// ---------------------------------------------------------------------------
// Events.
// ---------------------------------------------------------------------------

// @ts-expect-error the pop payload has `count`, not `screens`
NavStack(h).on("pop", ({ screens }) => Msg.WentBack({ count: screens }))

// @ts-expect-error a stack has no press event
NavStack(h).on("press", Msg.Other())

// @ts-expect-error a screen has no pop event
NavScreen(h).on("pop", Msg.Other())

// @ts-expect-error the pop handler must return the view's message type
NavStack(h).on("pop", ({ count }) => ({ _tag: "Popped", count }))

Stack.view(h, stack, {
  // @ts-expect-error onPop must return the view's message type
  onPop: (count) => count,
  screen: (screen) => screen
})

// ---------------------------------------------------------------------------
// Screen options and children.
// ---------------------------------------------------------------------------

// @ts-expect-error a title is a string
NavScreen(h).options({ title: 1 })

// @ts-expect-error presentation is 'card' or 'modal'
NavScreen(h).options({ presentation: "sheet" })

// @ts-expect-error largeTitle is a boolean
NavScreen(h).options({ largeTitle: "yes" })

// @ts-expect-error an option nitro-ui-navigation doesn't have
NavScreen(h).options({ tabBarBadge: "1" })

// @ts-expect-error sheetInitialDetentIndex is a number or 'last'
NavScreen(h).options({ sheetInitialDetentIndex: "first" })

// @ts-expect-error a screen holds elements, not bare text
NavScreen(h).children("Hello")

// @ts-expect-error a stack holds only screens
NavStack(h).children(h.view)

export { wrongModel }
