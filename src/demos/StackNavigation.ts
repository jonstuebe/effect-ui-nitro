// Stack navigation demo: a list of three items; tapping one pushes a typed
// Detail route showing its params, which can push another level or pop to
// the root. The model's stack is shown on every screen, so it can be checked
// against what native shows after a back tap or an edge swipe.
import { UiSchema } from "@effect/ui"
import { Schema } from "effect"
import * as Stack from "../effect-ui-nitro/navigation/Stack"
import * as NitroUi from "../effect-ui-nitro/NitroUi"

export const Route = UiSchema.TaggedEnum({
  List: {},
  Detail: { id: Schema.Number, name: Schema.String, depth: Schema.Number }
})
export type Route = typeof Route.Type

const items = [
  { id: 1, name: "Apples" },
  { id: 2, name: "Bananas" },
  { id: 3, name: "Cherries" }
] as const

export const Message = UiSchema.TaggedEnum({
  TappedItem: { id: Schema.Number, name: Schema.String },
  TappedDeeper: {},
  TappedPopToRoot: {},
  TappedReplace: {},
  WentBack: { count: Schema.Number }
})

const describe = (stack: Stack.Stack<Route>) =>
  Stack.routes(stack)
    .map((route) => Route.match(route, { List: () => "List", Detail: ({ id, depth }) => `Detail(${id}, ${depth})` }))
    .join(" › ")

const Button = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg) =>
  h.view
    .layout({ marginTop: 12, paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
    .style({ cornerRadius: 12, background: "rgba(120, 120, 128, 0.16)" })
    .on("press", onPress)
    .children(h.text.typography({ fontSize: 17, color: "#007aff" }).children(label))

const Row = <Msg>(h: NitroUi.H<Msg>, label: string, onPress: Msg) =>
  h.view
    .layout({ paddingVertical: 16, paddingHorizontal: 20, flexDirection: "row", justifyContent: "space-between" })
    .style({ background: "#ffffff" })
    .on("press", onPress)
    .children(
      h.text.typography({ fontSize: 17 }).children(label),
      h.text.typography({ fontSize: 17, color: "#c7c7cc" }).children("›")
    )

export const StackNavigation = NitroUi.component({
  name: "StackNavigation",
  model: Schema.Struct({
    stack: Stack.schema(Route),
    // Each native back's count, to check that nothing pops twice.
    nativePops: Schema.Array(Schema.Number)
  }),
  message: Message
}).make({
  init: () => ({ stack: Stack.make(Route.List()), nativePops: [] }),
  update: {
    TappedItem: ($, { id, name }) =>
      $.evolve({ stack: (stack) => Stack.push(stack, Route.Detail({ id, name, depth: 1 })) }),
    TappedDeeper: ($) =>
      $.evolve({
        stack: (stack) => {
          const top = Stack.top(stack)
          return top._tag === "Detail" ? Stack.push(stack, Route.Detail({ ...top, depth: top.depth + 1 })) : stack
        }
      }),
    TappedReplace: ($) =>
      $.evolve({
        stack: (stack) => {
          const top = Stack.top(stack)
          return top._tag === "Detail" ? Stack.replace(stack, Route.Detail({ ...top, id: top.id + 100 })) : stack
        }
      }),
    TappedPopToRoot: ($) => $.evolve({ stack: Stack.popToRoot }),
    WentBack: ($, { count }) =>
      $.evolve({ stack: (stack) => Stack.pop(stack, count), nativePops: (pops) => [...pops, count] })
  },
  view: (h, model) => {
    const status = h.text
      .layout({ marginTop: 24, marginHorizontal: 20 })
      .typography({ fontSize: 13, color: "#8e8e93" })
      .children(
        `Model stack: ${describe(model.stack)}\nNative back events: ${model.nativePops.join(", ") || "none"}`
      )
    return Stack.view(h, model.stack, {
      onPop: (count) => Message.WentBack({ count }),
      screen: (screen, route) =>
        Route.match(route, {
          List: () =>
            screen.options({ title: "Fruit", largeTitle: true }).children(
              h.view.layout({ flex: 1 }).style({ background: "#f2f2f7" }).children(
                h.view.layout({ marginTop: 12 }).children(
                  items.map((item) => Row(h, item.name, Message.TappedItem(item)))
                ),
                status
              )
            ),
          Detail: ({ id, name, depth }) =>
            screen.options({ title: `${name} ${depth}` }).children(
              h.view.layout({ flex: 1, paddingHorizontal: 20, paddingTop: 20 }).children(
                h.text.typography({ fontSize: 28, fontWeight: "bold" }).children(name),
                h.text.typography({ fontSize: 17, color: "#3c3c43" }).children(`id: ${id}`),
                h.text.typography({ fontSize: 17, color: "#3c3c43" }).children(`depth: ${depth}`),
                Button(h, "Push another level", Message.TappedDeeper()),
                Button(h, "Replace this screen", Message.TappedReplace()),
                Button(h, "Pop to root", Message.TappedPopToRoot()),
                status
              )
            )
        })
    })
  }
})
