/**
 * The tool contract executor (PRD F5 / Section 06 / Section 08).
 *
 * The Study's chat model returns intent JSON (create_task, update_task,
 * complete_task, move_block, start_delegation, query_ledger). The server
 * executes each intent against SQLite, rejecting malformed or out-of-bounds
 * intents, and writes an audit ledger row for every state change.
 *
 * Otto's prose and Otto's actions are separate, auditable parts of one reply.
 */

import { randomUUID } from "node:crypto"

const KINDS = ["deep", "quick", "admin", "errand", "someday"]
const ENERGIES = ["low", "medium", "high"]
const STATUSES = ["inbox", "today", "later", "done"]

function uid() {
  return randomUUID().slice(0, 8)
}

/** The tool schema advertised to the model (compact). */
export const TOOL_SCHEMA = {
  create_task: { title: "string", kind: "?enum", energy: "?enum", minutes: "?number", due: "?date" },
  update_task: { id: "string", status: "?enum", minutes: "?number", due: "?date", title: "?string" },
  complete_task: { id: "string" },
  move_block: { date: "string", taskId: "string", start: "HH:MM", end: "HH:MM" },
  start_delegation: { taskId: "string", delegationType: "enum" },
  query_ledger: { limit: "?number" },
}

/**
 * Execute a single tool intent. Pure-ish: takes a db handle and an intent,
 * returns { ok, result?, error? }. Writes a ledger row on success.
 *
 * @param db        better-sqlite3 database
 * @param intent    { tool, args }
 * @param source    audit source string
 */
export function executeIntent(db, intent, source = "study") {
  if (!intent || typeof intent.tool !== "string") {
    return { ok: false, error: "intent missing tool" }
  }
  const args = intent.args ?? {}
  const handler = HANDLERS[intent.tool]
  if (!handler) return { ok: false, error: `unknown tool: ${intent.tool}` }

  const res = handler(db, args)
  if (res.ok) {
    db.prepare(
      "INSERT INTO ledger (id, action, detail, source, created_at) VALUES (?,?,?,?,?)"
    ).run(uid(), intent.tool, JSON.stringify({ args, result: res.result }), source, Date.now())
  }
  return res
}

/** Execute a list of intents, returning per-intent results. */
export function executeIntents(db, intents = [], source = "study") {
  return intents.map((i) => ({ tool: i.tool, ...executeIntent(db, i, source) }))
}

function getTask(db, id) {
  return db.prepare("SELECT * FROM tasks WHERE id = ?").get(id)
}

const HANDLERS = {
  create_task(db, a) {
    const title = typeof a.title === "string" ? a.title.trim() : ""
    if (!title) return { ok: false, error: "create_task: title required" }
    const kind = KINDS.includes(a.kind) ? a.kind : "quick"
    const energy = ENERGIES.includes(a.energy) ? a.energy : "medium"
    let minutes = Number(a.minutes)
    if (!Number.isFinite(minutes) || minutes <= 0) minutes = 15
    minutes = Math.min(600, Math.round(minutes))
    const due = typeof a.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.due) ? a.due : null
    const id = uid()
    db.prepare(
      "INSERT INTO tasks (id,title,kind,energy,minutes,due,status,created_at) VALUES (?,?,?,?,?,?,?,?)"
    ).run(id, title, kind, energy, minutes, due, "today", Date.now())
    return { ok: true, result: { id, title } }
  },

  update_task(db, a) {
    if (typeof a.id !== "string") return { ok: false, error: "update_task: id required" }
    const task = getTask(db, a.id)
    if (!task) return { ok: false, error: `update_task: no task ${a.id}` }
    const fields = []
    const vals = []
    if (a.status !== undefined) {
      if (!STATUSES.includes(a.status)) return { ok: false, error: "update_task: bad status" }
      fields.push("status = ?")
      vals.push(a.status)
    }
    if (a.minutes !== undefined) {
      const m = Number(a.minutes)
      if (!Number.isFinite(m) || m <= 0 || m > 600)
        return { ok: false, error: "update_task: minutes out of bounds" }
      fields.push("minutes = ?")
      vals.push(Math.round(m))
    }
    if (a.due !== undefined) {
      if (a.due !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(a.due)))
        return { ok: false, error: "update_task: bad due date" }
      fields.push("due = ?")
      vals.push(a.due)
    }
    if (a.title !== undefined) {
      const t = String(a.title).trim()
      if (!t) return { ok: false, error: "update_task: empty title" }
      fields.push("title = ?")
      vals.push(t)
    }
    if (fields.length === 0) return { ok: false, error: "update_task: nothing to update" }
    db.prepare(`UPDATE tasks SET ${fields.join(", ")} WHERE id = ?`).run(...vals, a.id)
    return { ok: true, result: { id: a.id } }
  },

  complete_task(db, a) {
    if (typeof a.id !== "string") return { ok: false, error: "complete_task: id required" }
    const task = getTask(db, a.id)
    if (!task) return { ok: false, error: `complete_task: no task ${a.id}` }
    db.prepare("UPDATE tasks SET status = 'done', completed_at = ? WHERE id = ?").run(
      Date.now(),
      a.id
    )
    return { ok: true, result: { id: a.id } }
  },

  move_block(db, a) {
    if (typeof a.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(a.date))
      return { ok: false, error: "move_block: bad date" }
    if (!/^\d{2}:\d{2}$/.test(String(a.start)) || !/^\d{2}:\d{2}$/.test(String(a.end)))
      return { ok: false, error: "move_block: bad time" }
    const row = db.prepare("SELECT * FROM plans WHERE date = ?").get(a.date)
    if (!row) return { ok: false, error: `move_block: no plan for ${a.date}` }
    const blocks = JSON.parse(row.blocks)
    const block = blocks.find((b) => b.taskId === a.taskId)
    if (!block) return { ok: false, error: "move_block: block not found" }
    block.start = a.start
    block.end = a.end
    db.prepare("UPDATE plans SET blocks = ?, updated_at = ? WHERE date = ?").run(
      JSON.stringify(blocks),
      Date.now(),
      a.date
    )
    return { ok: true, result: { taskId: a.taskId, start: a.start, end: a.end } }
  },

  start_delegation(db, a) {
    if (typeof a.taskId !== "string") return { ok: false, error: "start_delegation: taskId required" }
    const task = getTask(db, a.taskId)
    if (!task) return { ok: false, error: `start_delegation: no task ${a.taskId}` }
    const types = ["draft", "research", "outline", "decompose", "brief"]
    const delegationType = types.includes(a.delegationType) ? a.delegationType : "draft"
    const id = uid()
    db.prepare(
      "INSERT INTO jobs (id,type,status,input,attempts,max_attempts,run_after,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)"
    ).run(
      id,
      "delegation",
      "queued",
      JSON.stringify({ delegationType, task: { id: task.id, title: task.title, kind: task.kind } }),
      0,
      3,
      0,
      Date.now(),
      Date.now()
    )
    return { ok: true, result: { jobId: id, delegationType } }
  },

  query_ledger(db, a) {
    let limit = Number(a.limit)
    if (!Number.isFinite(limit) || limit <= 0) limit = 10
    limit = Math.min(100, Math.round(limit))
    const rows = db
      .prepare("SELECT action, detail, source, created_at FROM ledger ORDER BY created_at DESC LIMIT ?")
      .all(limit)
    return { ok: true, result: { entries: rows } }
  },
}
