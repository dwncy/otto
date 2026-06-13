/**
 * The application factory. Wires SQLite + queue + handlers + SSE + scheduler
 * into an Express app and returns { app, queue, db, hub, ... } so the whole
 * thing can be driven in-process by tests with a FakeRunner, and booted for
 * real by server/index.mjs.
 *
 * The runner is injected. When the real Codex runtime is unreachable (no CLI
 * auth — e.g. this sandbox), the caller passes a FakeRunner, which is also the
 * graceful-degradation fallback engine.
 */

import express from "express"
import { randomUUID } from "node:crypto"
import { join, resolve } from "node:path"
import { readFileSync, existsSync } from "node:fs"
import { openDb } from "./db.mjs"
import { JobQueue } from "./queue.mjs"
import { buildHandlers, buildOnDeliver } from "./handlers.mjs"
import { SSEHub } from "./sse.mjs"
import { executeIntents, TOOL_SCHEMA } from "./tools.mjs"
import { buildFallbackPlan, replanFromNow, toMin } from "./planner.mjs"
import { eventToBlock, syncFeeds } from "./ics.mjs"
import {
  estimateInflation,
  detectRecurring,
  detectFlakes,
} from "./dossier-math.mjs"
import { renderTTS } from "./tts.mjs"

export function createApp({ runner, db, deskDir, dbPath } = {}) {
  db = db ?? openDb(dbPath)
  deskDir = deskDir ?? resolve(process.env.OTTO_DESK ?? "./OttoDesk")
  const audioDir = resolve(process.env.OTTO_AUDIO ?? "./data/audio")

  const hub = new SSEHub()
  const handlers = buildHandlers(db)
  const onDeliver = buildOnDeliver(db, deskDir)

  const queue = new JobQueue(db, runner, { handlers, onDeliver })

  // Wire queue transitions to the SSE channel (job tray lives off these).
  queue.on("job", (job) => hub.emit("job", job))
  queue.on("delivered", (job, result) => hub.emit("delivered", { job, result }))
  queue.on("failed", (job) => hub.emit("job", job))

  // Chat replies stream token-by-token over the same SSE channel (PRD F5 /
  // Story 24). The Study subscribes to `chat-token` and accumulates the delta
  // against the job's day, so the reply visibly grows as Otto composes it.
  queue.on("token", (job, delta) => {
    if (job.type === "chat") {
      hub.emit("chat-token", { jobId: job.id, day: job.input?.day ?? null, delta })
    }
  })

  const app = express()
  app.use(express.json({ limit: "1mb" }))

  /* ----------------------------- health ----------------------------- */
  app.get("/api/health", async (_req, res) => {
    const available = await runner.available().catch(() => false)
    const engine = runner.engine ?? (available ? "codex" : "fallback")
    res.json({ ok: true, engine, available, desk: deskDir })
  })

  /* ------------------------------- SSE ------------------------------ */
  app.get("/api/events", (req, res) => hub.add(res))

  /* ------------------------------ tasks ----------------------------- */
  app.get("/api/state", (_req, res) => {
    res.json({
      tasks: allTasks(db),
      jobs: queue.list({ limit: 30 }),
      artifacts: allArtifacts(db),
      plan: todayPlan(db),
      dossier: allDossier(db),
      events: allEvents(db),
    })
  })

  app.post("/api/tasks", (req, res) => {
    const { title, kind = "quick", energy = "medium", minutes = 15, due = null, status = "inbox" } = req.body ?? {}
    if (!title?.trim()) return res.status(400).json({ error: "title required" })
    const id = randomUUID().slice(0, 8)
    db.prepare(
      "INSERT INTO tasks (id,title,kind,energy,minutes,due,status,created_at) VALUES (?,?,?,?,?,?,?,?)"
    ).run(id, title.trim(), kind, energy, minutes, due, status, Date.now())
    const task = db.prepare("SELECT * FROM tasks WHERE id=?").get(id)
    hub.emit("tasks", allTasks(db))
    res.json(rowTask(task))
  })

  app.patch("/api/tasks/:id", (req, res) => {
    const task = db.prepare("SELECT * FROM tasks WHERE id=?").get(req.params.id)
    if (!task) return res.status(404).json({ error: "not found" })
    const { status, minutes, due, title, actualMinutes } = req.body ?? {}
    const sets = []
    const vals = []
    if (status !== undefined) { sets.push("status=?"); vals.push(status) }
    if (minutes !== undefined) { sets.push("minutes=?"); vals.push(minutes) }
    if (due !== undefined) { sets.push("due=?"); vals.push(due) }
    if (title !== undefined) { sets.push("title=?"); vals.push(title) }
    if (status === "done") { sets.push("completed_at=?"); vals.push(Date.now()) }
    if (actualMinutes !== undefined) { sets.push("actual_minutes=?"); vals.push(actualMinutes) }
    if (sets.length) db.prepare(`UPDATE tasks SET ${sets.join(",")} WHERE id=?`).run(...vals, req.params.id)
    hub.emit("tasks", allTasks(db))
    res.json(rowTask(db.prepare("SELECT * FROM tasks WHERE id=?").get(req.params.id)))
  })

  app.delete("/api/tasks/:id", (req, res) => {
    db.prepare("DELETE FROM tasks WHERE id=?").run(req.params.id)
    hub.emit("tasks", allTasks(db))
    res.json({ ok: true })
  })

  app.post("/api/tasks/:id/snooze", (req, res) => {
    db.prepare("UPDATE tasks SET snooze_count = snooze_count + 1 WHERE id=?").run(req.params.id)
    res.json({ ok: true })
  })

  /* ------------------------------- jobs ----------------------------- */
  app.get("/api/jobs", (req, res) => res.json(queue.list({ status: req.query.status, limit: 50 })))

  app.post("/api/parse", (req, res) => {
    const { text } = req.body ?? {}
    if (!text?.trim()) return res.status(400).json({ error: "text required" })
    const job = queue.enqueue("parse", { text })
    res.status(202).json({ job }) // async: instant capture, results stream in
  })

  app.post("/api/pick", (req, res) => {
    const { energy = "medium" } = req.body ?? {}
    const job = queue.enqueue("pick", { energy, tasks: allTasks(db) })
    res.status(202).json({ job })
  })

  /* --------------------------- delegations -------------------------- */
  app.post("/api/delegate", (req, res) => {
    const { taskId, delegationType = "draft" } = req.body ?? {}
    const task = db.prepare("SELECT * FROM tasks WHERE id=?").get(taskId)
    if (!task) return res.status(404).json({ error: "task not found" })
    const job = queue.enqueue("delegation", { delegationType, task: rowTask(task) })
    res.status(202).json({ job })
  })

  app.get("/api/artifacts", (_req, res) => res.json(allArtifacts(db)))

  app.get("/api/artifacts/:id", (req, res) => {
    const a = db.prepare("SELECT * FROM artifacts WHERE id=?").get(req.params.id)
    if (!a) return res.status(404).json({ error: "not found" })
    const content = existsSync(a.path) ? readFileSync(a.path, "utf8") : ""
    res.json({ ...artifactRow(a), content })
  })

  app.post("/api/artifacts/:id/approve", (req, res) => {
    db.prepare("UPDATE artifacts SET status='approved' WHERE id=?").run(req.params.id)
    const a = db.prepare("SELECT * FROM artifacts WHERE id=?").get(req.params.id)
    if (a?.job_id) queue.approve(a.job_id)
    res.json({ ok: true })
  })

  app.post("/api/artifacts/:id/bin", (req, res) => {
    db.prepare("UPDATE artifacts SET status='binned' WHERE id=?").run(req.params.id)
    const a = db.prepare("SELECT * FROM artifacts WHERE id=?").get(req.params.id)
    if (a?.job_id) queue.bin(a.job_id)
    res.json({ ok: true })
  })

  // Revise: one-line instruction spawns a follow-up job on the same thread.
  app.post("/api/artifacts/:id/revise", (req, res) => {
    const a = db.prepare("SELECT * FROM artifacts WHERE id=?").get(req.params.id)
    if (!a) return res.status(404).json({ error: "not found" })
    const { instruction } = req.body ?? {}
    const parent = queue.get(a.job_id)
    const input = { ...(parent?.input ?? {}), revision: instruction }
    const job = queue.enqueue("delegation", input, {
      threadId: parent?.threadId ?? null,
      parentId: a.job_id,
    })
    res.status(202).json({ job })
  })

  /* ------------------------------- plan ----------------------------- */
  app.get("/api/plan", (req, res) => {
    const date = req.query.date ?? today()
    const plan = db.prepare("SELECT * FROM plans WHERE date=?").get(date)
    res.json(plan ? planRow(plan) : null)
  })

  app.post("/api/plan", (req, res) => {
    const date = req.body?.date ?? today()
    const planInput = buildPlanInput(db, date)
    const job = queue.enqueue("plan", { date, planInput })
    res.status(202).json({ job })
  })

  // "The day got away from me" — replan from now (deterministic, instant).
  app.post("/api/plan/replan", (req, res) => {
    const date = req.body?.date ?? today()
    const plan = db.prepare("SELECT * FROM plans WHERE date=?").get(date)
    const now = new Date()
    const nowMin = now.getHours() * 60 + now.getMinutes()
    const events = eventsForDate(db, date).map(eventToBlock)
    const corrections = dossierCorrections(db)
    const replanned = replanFromNow({
      blocks: plan ? JSON.parse(plan.blocks) : [],
      events,
      nowMin,
      corrections,
    })
    const ts = Date.now()
    db.prepare(
      "INSERT OR REPLACE INTO plans (date,blocks,intro,created_at,updated_at) VALUES (?,?,?,?,?)"
    ).run(date, JSON.stringify(replanned.blocks), "The day got away from you — no judgment. Here's what's left, starting now.", ts, ts)
    hub.emit("plan", planRow(db.prepare("SELECT * FROM plans WHERE date=?").get(date)))
    res.json(planRow(db.prepare("SELECT * FROM plans WHERE date=?").get(date)))
  })

  /* ----------------------------- calendar --------------------------- */
  app.get("/api/feeds", (_req, res) => res.json(getFeeds(db)))
  app.post("/api/feeds", async (req, res) => {
    const { url } = req.body ?? {}
    if (!url) return res.status(400).json({ error: "url required" })
    const feeds = getFeeds(db)
    if (!feeds.includes(url)) feeds.push(url)
    db.prepare("INSERT OR REPLACE INTO kv (key,value) VALUES ('feeds',?)").run(JSON.stringify(feeds))
    const count = await syncFeeds(db, [url]).catch(() => 0)
    res.json({ feeds, imported: count })
  })

  /* ------------------------------ dossier --------------------------- */
  app.get("/api/dossier", (_req, res) => res.json(allDossier(db)))
  app.post("/api/dossier/:id/confirm", (req, res) => {
    db.prepare("UPDATE dossier SET status='confirmed', confirmed_at=? WHERE id=?").run(Date.now(), req.params.id)
    res.json({ ok: true })
  })
  app.post("/api/dossier/:id/dismiss", (req, res) => {
    db.prepare("UPDATE dossier SET status='dismissed' WHERE id=?").run(req.params.id)
    res.json({ ok: true })
  })
  app.patch("/api/dossier/:id", (req, res) => {
    const { observation } = req.body ?? {}
    if (observation) db.prepare("UPDATE dossier SET observation=? WHERE id=?").run(observation, req.params.id)
    res.json({ ok: true })
  })
  app.post("/api/reflect", (_req, res) => {
    const job = queue.enqueue("reflection", { stats: reflectionStats(db) })
    res.status(202).json({ job })
  })

  /* ------------------------------- study ---------------------------- */
  app.post("/api/chat", (req, res) => {
    const { message } = req.body ?? {}
    if (!message?.trim()) return res.status(400).json({ error: "message required" })
    const day = today()
    db.prepare("INSERT INTO chat (id,day,role,text,created_at) VALUES (?,?,?,?,?)").run(
      randomUUID().slice(0, 8), day, "user", message, Date.now()
    )
    const job = queue.enqueue("chat", { message, day, tasks: allTasks(db) })
    res.status(202).json({ job })
  })

  app.get("/api/chat", (_req, res) => {
    const rows = db.prepare("SELECT * FROM chat WHERE day=? ORDER BY created_at ASC").all(today())
    res.json(rows.map((r) => ({ id: r.id, role: r.role, text: r.text, actions: r.actions ? JSON.parse(r.actions) : [] })))
  })

  app.get("/api/ledger", (req, res) => {
    const limit = Math.min(100, Number(req.query.limit) || 30)
    res.json(db.prepare("SELECT * FROM ledger ORDER BY created_at DESC LIMIT ?").all(limit))
  })

  app.get("/api/tools", (_req, res) => res.json(TOOL_SCHEMA))

  /* ------------------------------ briefing -------------------------- */
  app.post("/api/briefing", (req, res) => {
    const date = req.body?.date ?? today()
    const plan = db.prepare("SELECT * FROM plans WHERE date=?").get(date)
    const job = queue.enqueue("briefing", { date, plan: plan ? planRow(plan) : { blocks: [] } })
    res.status(202).json({ job })
  })

  app.get("/api/briefing", (req, res) => {
    const date = req.query.date ?? today()
    const script = db.prepare("SELECT value FROM kv WHERE key=?").get(`briefing:${date}`)?.value
    res.json({ date, script: script ?? null })
  })

  app.get("/api/briefing/audio", (req, res) => {
    const date = req.query.date ?? today()
    const script = db.prepare("SELECT value FROM kv WHERE key=?").get(`briefing:${date}`)?.value
    if (!script) return res.status(404).json({ error: "no briefing yet" })
    const { path, engine } = renderTTS(script, join(audioDir, `${date}.wav`))
    res.setHeader("X-TTS-Engine", engine)
    res.sendFile(resolve(path))
  })

  /* ------------------------------ migrate --------------------------- */
  // One-time import of existing localStorage state (PRD Section 06).
  app.post("/api/migrate", (req, res) => {
    const tasks = req.body?.tasks
    if (!Array.isArray(tasks)) return res.status(400).json({ error: "tasks array required" })
    const existing = db.prepare("SELECT COUNT(*) c FROM tasks").get().c
    if (existing > 0) return res.json({ ok: true, imported: 0, note: "already populated" })
    const insert = db.prepare(
      "INSERT INTO tasks (id,title,kind,energy,minutes,due,status,created_at,completed_at) VALUES (?,?,?,?,?,?,?,?,?)"
    )
    const tx = db.transaction((rows) => {
      for (const t of rows) {
        insert.run(t.id ?? randomUUID().slice(0, 8), t.title, t.kind ?? "quick", t.energy ?? "medium",
          t.minutes ?? 15, t.due ?? null, t.status ?? "inbox", t.createdAt ?? Date.now(), t.completedAt ?? null)
      }
    })
    tx(tasks)
    res.json({ ok: true, imported: tasks.length })
  })

  return { app, queue, db, hub, deskDir, audioDir }
}

/* ------------------------------ helpers ----------------------------- */

function today() {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
function pad(n) { return String(n).padStart(2, "0") }

function rowTask(r) {
  return {
    id: r.id, title: r.title, kind: r.kind, energy: r.energy, minutes: r.minutes,
    due: r.due ?? undefined, status: r.status, createdAt: r.created_at,
    completedAt: r.completed_at ?? undefined, actualMinutes: r.actual_minutes ?? undefined,
    snoozeCount: r.snooze_count ?? 0,
  }
}
function allTasks(db) { return db.prepare("SELECT * FROM tasks ORDER BY created_at DESC").all().map(rowTask) }

function artifactRow(a) {
  return { id: a.id, jobId: a.job_id, type: a.type, title: a.title, marginNote: a.margin_note, status: a.status, createdAt: a.created_at }
}
function allArtifacts(db) { return db.prepare("SELECT * FROM artifacts ORDER BY created_at DESC").all().map(artifactRow) }

function planRow(p) {
  return { date: p.date, blocks: JSON.parse(p.blocks), intro: p.intro, createdAt: p.created_at, updatedAt: p.updated_at }
}
function todayPlan(db) {
  const p = db.prepare("SELECT * FROM plans WHERE date=?").get(today())
  return p ? planRow(p) : null
}

function dossierRow(d) {
  return { id: d.id, observation: d.observation, kind: d.kind, status: d.status, provenance: d.provenance, createdAt: d.created_at }
}
function allDossier(db) { return db.prepare("SELECT * FROM dossier ORDER BY created_at DESC").all().map(dossierRow) }

function allEvents(db) {
  return db.prepare("SELECT * FROM events WHERE date=? ORDER BY start ASC").all(today())
}
function eventsForDate(db, date) {
  return db.prepare("SELECT * FROM events WHERE date=? ORDER BY start ASC").all(date)
}

function getFeeds(db) {
  const row = db.prepare("SELECT value FROM kv WHERE key='feeds'").get()
  return row ? JSON.parse(row.value) : []
}

export function dossierCorrections(db) {
  const records = db
    .prepare("SELECT kind, minutes AS estMinutes, actual_minutes AS actualMinutes FROM tasks WHERE actual_minutes IS NOT NULL")
    .all()
  return estimateInflation(records)
}

export function buildPlanInput(db, date) {
  const tasks = allTasks(db)
  const events = eventsForDate(db, date).map(eventToBlock)
  return { tasks, events, date, corrections: dossierCorrections(db) }
}

function reflectionStats(db) {
  const completions = db
    .prepare("SELECT title, completed_at AS completedAt FROM tasks WHERE completed_at IS NOT NULL")
    .all()
  const recRecords = db
    .prepare("SELECT kind, minutes AS estMinutes, actual_minutes AS actualMinutes FROM tasks WHERE actual_minutes IS NOT NULL")
    .all()
  const inflation = estimateInflation(recRecords)
  const recurring = detectRecurring(completions)
  const flakes = detectFlakes(
    db.prepare("SELECT title, snooze_count AS snoozeCount FROM tasks").all()
  )
  const stats = []
  for (const [kind, factor] of Object.entries(inflation)) stats.push({ kind: "estimate", label: kind, factor })
  for (const r of recurring) stats.push({ kind: "recurrence", label: r.title, intervalDays: r.intervalDays })
  for (const f of flakes) stats.push({ kind: "flake", label: f.title, snoozeCount: f.snoozeCount })
  return stats
}

// re-exports used by the server boot
export { buildFallbackPlan, toMin }
