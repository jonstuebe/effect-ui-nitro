// SPIKE (throwaway): does Margelo's nitro-sqlite 11.0.0-alpha.1 work on
// nitro-ui 0.3.0? One button runs every check in order and shows one line per
// step, "ok" or "ERR", so the result can be read off a device. Nothing here
// is the real Effect SqlClient driver; it calls the managed JS API directly.
import { Command, UiSchema } from "@effect/ui"
import { Effect, Schema } from "effect"
import { open, SQLiteError, type DatabaseChange } from "nitro-sqlite"
import * as Color from "../effect-ui-nitro/Color"
import * as NitroUi from "../effect-ui-nitro/NitroUi"

const SqliteSpikeMessage = UiSchema.TaggedEnum({
  ClickedRun: {},
  Ran: { lines: Schema.Array(Schema.String) }
})

const describeError = (error: unknown): string => {
  const e = SQLiteError.fromError(error)
  // First line only: Nitro appends the method name or a stack trace.
  return `ERR type=${String(e.type)} msg=${e.message.split("\n")[0]}`
}

const describeChanges = (changes: ReadonlyArray<DatabaseChange>) =>
  changes.map((c) => `${c.operation} ${c.database}.${c.table}#${c.rowId}`).join(", ")

// Resolves with the next committed batch, or "timeout" after `ms`.
const nextChange = (waiters: Array<(changes: ReadonlyArray<DatabaseChange>) => void>, ms = 2000) =>
  new Promise<string>((resolve) => {
    const timer = setTimeout(() => resolve("timeout: listener did not fire"), ms)
    waiters.push((changes) => {
      clearTimeout(timer)
      resolve(`fired: [${describeChanges(changes)}]`)
    })
  })

const runSpike = async (): Promise<ReadonlyArray<string>> => {
  const lines: Array<string> = []
  const step = async (label: string, run: () => unknown) => {
    const started = Date.now()
    try {
      const value = await run()
      lines.push(`${label}: ok ${typeof value === "string" ? value : JSON.stringify(value)} (${Date.now() - started}ms)`)
    } catch (error) {
      lines.push(`${label}: ${describeError(error)}`)
    }
  }

  let db: ReturnType<typeof open>
  try {
    db = open({ name: "spike.sqlite" })
    lines.push("open spike.sqlite: ok")
  } catch (error) {
    lines.push(`open spike.sqlite: ${describeError(error)}`)
    return lines
  }

  const waiters: Array<(changes: ReadonlyArray<DatabaseChange>) => void> = []
  const allChanges: Array<string> = []
  const subscription = db.addChangeListener((changes) => {
    allChanges.push(describeChanges(changes))
    waiters.splice(0).forEach((w) => w(changes))
  })
  lines.push("addChangeListener: registered")

  await step("sync sqlite_version()", () => db.execute<{ v: string }>("SELECT sqlite_version() AS v").rows._array[0]?.v)
  await step("sync CREATE TABLE", () =>
    db.execute("CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, title TEXT NOT NULL, at INTEGER NOT NULL)")
      .rowsAffected)

  // Async insert, then wait for the listener (fires after commit, on the JS thread).
  const inserted = nextChange(waiters)
  await step("async INSERT", async () => {
    const r = await db.executeAsync("INSERT INTO notes (title, at) VALUES (?, ?)", [`note ${Date.now()}`, Date.now()])
    return { insertId: r.insertId, rowsAffected: r.rowsAffected }
  })
  await step("change listener (autocommit insert)", () => inserted)

  await step("async SELECT last row", async () => {
    const r = await db.executeAsync<{ id: number; title: string }>(
      "SELECT id, title FROM notes ORDER BY id DESC LIMIT 1"
    )
    return r.rows._array[0]
  })
  await step("sync executeRaw COUNT", () => {
    const r = db.executeRaw("SELECT COUNT(*) AS n FROM notes")
    return { columnNames: r.columnNames, rows: r.rows }
  })

  // What our Effect driver does for transactions: raw BEGIN/COMMIT statements.
  const committed = nextChange(waiters)
  await step("async raw BEGIN/INSERT x2/COMMIT", async () => {
    await db.executeAsync("BEGIN")
    await db.executeAsync("INSERT INTO notes (title, at) VALUES (?, ?)", ["tx a", Date.now()])
    await db.executeAsync("INSERT INTO notes (title, at) VALUES (?, ?)", ["tx b", Date.now()])
    await db.executeAsync("COMMIT")
    return "committed"
  })
  await step("change listener (one batch for the tx)", () => committed)

  // Prepared statement reuse.
  await step("prepare + execute x2 + finalize", () => {
    const stmt = db.prepare("SELECT title FROM notes WHERE id = ?")
    const a = stmt.execute<{ title: string }>([1]).rows._array[0]?.title
    const b = stmt.execute<{ title: string }>([2]).rows._array[0]?.title
    stmt.finalize()
    return [a, b]
  })

  // Error shapes the driver must map to SqlError.
  await step("constraint error (dup PK, sync)", () => db.execute("INSERT INTO notes (id, title, at) VALUES (1, 'dup', 0)"))
  await step("syntax error (async)", () => db.executeAsync("SELEC nope"))

  // A sync call while async work is queued: the docs say it throws "busy".
  await step("sync while async pending", async () => {
    const pending = db.executeAsync("SELECT COUNT(*) FROM notes")
    try {
      return db.execute("SELECT 1 AS one").rows._array[0]
    } finally {
      await pending
    }
  })

  await step("listener batches seen", () => allChanges.length)
  subscription.remove()
  await step("close", () => {
    db.close()
    return "closed"
  })
  return lines
}

const RunSpike = Command.make("RunSqliteSpike", {}, () =>
  Effect.promise(runSpike).pipe(Effect.map((lines) => SqliteSpikeMessage.Ran({ lines }))))

export const SqliteSpikeDemo = NitroUi.component({
  name: "SqliteSpikeDemo",
  model: Schema.Struct({ running: Schema.Boolean, lines: Schema.Array(Schema.String) }),
  message: SqliteSpikeMessage
}).make({
  init: () => ({ running: false, lines: [] as ReadonlyArray<string> }),
  update: {
    ClickedRun: ($) => $.model.running ? $ : $.evolve({ running: true }).run(RunSpike.make()),
    Ran: ($, { lines }) => $.evolve({ running: false, lines })
  },
  view: (h, { running, lines }) =>
    h.scrollView.layout({ flex: 1 }).style({ background: Color.system.groupedBackground }).children(
      h.view.layout({ padding: 20, gap: 10 }).children(
        h.text.typography({ fontSize: 15, color: Color.system.secondaryLabel }).children(
          "nitro-sqlite 11.0.0-alpha.1 spike. Each tap opens spike.sqlite, runs every step, and closes it."
        ),
        h.view
          .layout({ paddingVertical: 12, paddingHorizontal: 20, alignItems: "center" })
          .style({ cornerRadius: 12, background: Color.system.fill })
          .on("press", SqliteSpikeMessage.ClickedRun())
          .children(h.text.typography({ fontSize: 17, color: Color.system.blue }).children(
            running ? "Running…" : "Run SQLite spike"
          )),
        lines.length === 0
          ? h.text.typography({ fontSize: 15 }).children("Not run yet.")
          : lines.map((line) =>
            h.text.typography({ fontSize: 13, color: line.includes(": ERR") ? Color.system.red : Color.system.label })
              .children(line)
          )
      )
    )
})
