/**
 * Tool contract executor (PRD Section 08): every chat tool intent against a
 * seeded SQLite. Reject malformed / out-of-bounds intents; verify the audit
 * ledger row.
 */

import { describe, it, expect, beforeEach } from "vitest"
import { openDb } from "../server/lib/db.mjs"
import { executeIntent, executeIntents } from "../server/lib/tools.mjs"

let db
beforeEach(() => {
  db = openDb(":memory:")
  db.prepare(
    "INSERT INTO tasks (id,title,kind,energy,minutes,due,status,created_at) VALUES (?,?,?,?,?,?,?,?)"
  ).run("seed1", "Send invoice", "admin", "medium", 20, "2026-06-13", "today", Date.now())
})

function ledgerCount() {
  return db.prepare("SELECT COUNT(*) c FROM ledger").get().c
}

describe("create_task", () => {
  it("creates a task and writes a ledger row", () => {
    const res = executeIntent(db, { tool: "create_task", args: { title: "Call bank" } })
    expect(res.ok).toBe(true)
    expect(db.prepare("SELECT COUNT(*) c FROM tasks").get().c).toBe(2)
    expect(ledgerCount()).toBe(1)
  })

  it("rejects a blank title without a ledger row", () => {
    const res = executeIntent(db, { tool: "create_task", args: { title: "  " } })
    expect(res.ok).toBe(false)
    expect(ledgerCount()).toBe(0)
  })

  it("coerces unknown kind/energy to safe defaults", () => {
    executeIntent(db, { tool: "create_task", args: { title: "X", kind: "nope", energy: "ultra" } })
    const t = db.prepare("SELECT * FROM tasks WHERE title='X'").get()
    expect(t.kind).toBe("quick")
    expect(t.energy).toBe("medium")
  })
})

describe("update_task / complete_task", () => {
  it("updates status", () => {
    const res = executeIntent(db, { tool: "update_task", args: { id: "seed1", status: "later" } })
    expect(res.ok).toBe(true)
    expect(db.prepare("SELECT status FROM tasks WHERE id='seed1'").get().status).toBe("later")
  })

  it("rejects out-of-bounds minutes", () => {
    const res = executeIntent(db, { tool: "update_task", args: { id: "seed1", minutes: 99999 } })
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/out of bounds/)
  })

  it("rejects update for a missing task", () => {
    const res = executeIntent(db, { tool: "update_task", args: { id: "ghost", status: "done" } })
    expect(res.ok).toBe(false)
  })

  it("completes a task", () => {
    const res = executeIntent(db, { tool: "complete_task", args: { id: "seed1" } })
    expect(res.ok).toBe(true)
    expect(db.prepare("SELECT status FROM tasks WHERE id='seed1'").get().status).toBe("done")
  })
})

describe("move_block", () => {
  beforeEach(() => {
    const blocks = [{ start: "09:00", end: "10:00", title: "Send invoice", taskId: "seed1", kind: "admin" }]
    db.prepare("INSERT INTO plans (date,blocks,intro,created_at,updated_at) VALUES (?,?,?,?,?)").run(
      "2026-06-13", JSON.stringify(blocks), "", Date.now(), Date.now()
    )
  })

  it("moves a block to a new time", () => {
    const res = executeIntent(db, {
      tool: "move_block",
      args: { date: "2026-06-13", taskId: "seed1", start: "11:00", end: "12:00" },
    })
    expect(res.ok).toBe(true)
    const blocks = JSON.parse(db.prepare("SELECT blocks FROM plans WHERE date='2026-06-13'").get().blocks)
    expect(blocks[0].start).toBe("11:00")
  })

  it("rejects a bad time format", () => {
    const res = executeIntent(db, {
      tool: "move_block",
      args: { date: "2026-06-13", taskId: "seed1", start: "9am", end: "noon" },
    })
    expect(res.ok).toBe(false)
  })
})

describe("start_delegation", () => {
  it("enqueues a delegation job", () => {
    const res = executeIntent(db, { tool: "start_delegation", args: { taskId: "seed1", delegationType: "draft" } })
    expect(res.ok).toBe(true)
    expect(db.prepare("SELECT COUNT(*) c FROM jobs WHERE type='delegation'").get().c).toBe(1)
  })

  it("rejects a missing task", () => {
    const res = executeIntent(db, { tool: "start_delegation", args: { taskId: "ghost" } })
    expect(res.ok).toBe(false)
  })
})

describe("query_ledger", () => {
  it("returns recent ledger entries, clamped", () => {
    executeIntent(db, { tool: "create_task", args: { title: "A" } })
    executeIntent(db, { tool: "create_task", args: { title: "B" } })
    const res = executeIntent(db, { tool: "query_ledger", args: { limit: 999 } })
    expect(res.ok).toBe(true)
    expect(res.result.entries.length).toBeGreaterThanOrEqual(2)
  })
})

describe("unknown / malformed intents", () => {
  it("rejects an unknown tool", () => {
    expect(executeIntent(db, { tool: "drop_database" }).ok).toBe(false)
  })
  it("rejects a non-intent", () => {
    expect(executeIntent(db, null).ok).toBe(false)
    expect(executeIntent(db, {}).ok).toBe(false)
  })
  it("executeIntents runs a batch", () => {
    const out = executeIntents(db, [
      { tool: "create_task", args: { title: "Batch1" } },
      { tool: "complete_task", args: { id: "seed1" } },
    ])
    expect(out.every((r) => r.ok)).toBe(true)
  })
})
