// 200 tappable rows, shown either by `h.list` (native, recycling cells) or by
// `h.scrollView` (every row laid out in one scrolling view). Tapping a row
// selects it; the header shows the selection, the scroll offset and how
// often the list reached its end.
import { Command, UiSchema } from "@effect/ui"
import { Effect, Schema } from "effect"
import * as NitroUi from "../effect-ui-nitro/NitroUi"
import * as Color from "../effect-ui-nitro/Color"

// A selected row: a light blue wash, stronger in dark mode.
const selectedRow = Color.dynamic("rgba(0, 122, 255, 0.14)", "rgba(10, 132, 255, 0.3)")

interface Row {
  readonly id: number
  readonly title: string
}

const rows: ReadonlyArray<Row> = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, title: `Row ${i + 1}` }))

const Mode = Schema.Literals(["list", "scrollView"])

export const ScrollListMessage = UiSchema.TaggedEnum({
  TappedRow: { id: Schema.Number },
  PickedMode: { mode: Mode },
  ScrolledRows: { y: Schema.Number },
  ReachedListEnd: { itemCount: Schema.Number },
  PulledToRefresh: {},
  CompletedRefresh: {}
})
type ScrollListMessage = typeof ScrollListMessage.Type

const Refresh = Command.make(
  "Refresh",
  {},
  () => Effect.sleep("1 second").pipe(Effect.as(ScrollListMessage.CompletedRefresh()))
)

const RowView = (h: NitroUi.H<ScrollListMessage>, row: Row, selected: boolean) =>
  h.view
    .layout({
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingVertical: 14,
      paddingHorizontal: 20
    })
    .style({ background: selected ? selectedRow : Color.system.secondaryGroupedBackground })
    .on("press", ScrollListMessage.TappedRow({ id: row.id }))
    .children(
      h.text.typography({ fontSize: 17, fontWeight: selected ? "semibold" : "regular" }).children(row.title),
      h.text.typography({ fontSize: 17, color: Color.system.blue }).children(selected ? "✓" : " ")
    )

const ModeButton = (
  h: NitroUi.H<ScrollListMessage>,
  label: string,
  mode: typeof Mode.Type,
  current: typeof Mode.Type
) =>
  h.view
    .layout({ flex: 1, paddingVertical: 8, alignItems: "center" })
    .style({ cornerRadius: 8, background: mode === current ? Color.system.blue : Color.system.fill })
    .on("press", ScrollListMessage.PickedMode({ mode }))
    .children(h.text.typography({ fontSize: 15, color: mode === current ? "#ffffff" : Color.system.blue }).children(label))

export const ScrollList = NitroUi.component({
  name: "ScrollList",
  model: Schema.Struct({
    mode: Mode,
    selected: Schema.Array(Schema.Number),
    scrollY: Schema.Number,
    endReached: Schema.Number,
    refreshing: Schema.Boolean
  }),
  message: ScrollListMessage
}).make({
  init: () => ({ mode: "list" as const, selected: [], scrollY: 0, endReached: 0, refreshing: false }),
  update: {
    TappedRow: ($, { id }) =>
      $.evolve({
        selected: (selected) => selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]
      }),
    PickedMode: ($, { mode }) => $.evolve({ mode, scrollY: 0 }),
    ScrolledRows: ($, { y }) => $.evolve({ scrollY: y }),
    ReachedListEnd: ($) => $.evolve({ endReached: (n) => n + 1 }),
    PulledToRefresh: ($) => $.evolve({ refreshing: true }).run(Refresh.make()),
    CompletedRefresh: ($) => $.evolve({ refreshing: false, selected: [] })
  },
  view: (h, model) => {
    const row = (item: Row) => h.lazy(RowView, item, model.selected.includes(item.id))
    return h.view.layout({ flex: 1 }).children(
      h.view.layout({ paddingTop: 64, paddingHorizontal: 20, paddingBottom: 12, gap: 6 }).style({
        background: Color.system.groupedBackground
      }).children(
        h.text.typography({ fontSize: 28, fontWeight: "bold" }).children("200 rows"),
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          `Selected ${model.selected.length} · `,
          model.mode === "list"
            ? `end reached ×${model.endReached}${model.refreshing ? " · refreshing" : ""}`
            : `y = ${Math.round(model.scrollY)}`
        ),
        h.view.layout({ flexDirection: "row", gap: 8, marginTop: 6 }).children(
          ModeButton(h, "List", "list", model.mode),
          ModeButton(h, "ScrollView", "scrollView", model.mode)
        )
      ),
      model.mode === "list"
        ? h.list
          .key("list")
          .listProps({ estimatedItemSize: 50, refreshing: model.refreshing, contentPadding: { bottom: 34 } })
          .on("endReached", ({ itemCount }) => ScrollListMessage.ReachedListEnd({ itemCount }))
          .on("refresh", ScrollListMessage.PulledToRefresh())
          .items(rows, { key: (item) => String(item.id), render: row })
        : h.scrollView
          .key("scrollView")
          .scrollProps({ showsVerticalScrollIndicator: true })
          .on("scroll", ({ offset }) => ScrollListMessage.ScrolledRows({ y: offset.y }))
          .children(rows.map(row))
    )
  }
})
