/**
 * The job queue — the deep module of Otto v2 (PRD Section 06, Section 08).
 *
 * Everything is a Job. One persistent entity with the state machine:
 *   queued -> running -> delivered -> approved | binned
 *   queued -> running -> failed (after max attempts) with retry/backoff
 *
 * The queue persists in SQLite, so it survives a process restart: any job left
 * "running" when the process died is reclaimed to "queued" on boot and re-run.
 * Delivery is idempotent (a job delivers its result exactly once). Every
 * transition emits an event for the SSE channel.
 *
 * The Codex call is performed by an injected JobRunner (real or fake), so the
 * whole queue is testable with no Codex present.
 */

import { EventEmitter } from "node:events"
import { randomUUID } from "node:crypto"
import { gate } from "./schema-gate.mjs"

export const JOB_STATES = [
  "queued",
  "running",
  "delivered",
  "approved",
  "binned",
  "failed",
]

const BACKOFF_BASE_MS = 500

export class JobQueue extends EventEmitter {
  /**
   * @param db      better-sqlite3 database (source of truth)
   * @param runner  a JobRunner (real CodexRunner or FakeRunner)
   * @param opts    { handlers, now, backoffBase, onDeliver }
   *                handlers: map jobType -> async (job, ctx) => { promptArgs }
   */
  constructor(db, runner, opts = {}) {
    super()
    this.db = db
    this.runner = runner
    this.now = opts.now ?? (() => Date.now())
    this.backoffBase = opts.backoffBase ?? BACKOFF_BASE_MS
    this.handlers = opts.handlers ?? {}
    this.onDeliver = opts.onDeliver // (job, result) => void  side effects on delivery
    this._running = false
    this._tickPromise = null
  }

  /** Reclaim orphaned "running" jobs after a crash/restart. */
  recover() {
    const now = this.now()
    const orphans = this.db
      .prepare("SELECT id FROM jobs WHERE status = 'running'")
      .all()
    for (const o of orphans) {
      this.db
        .prepare("UPDATE jobs SET status='queued', updated_at=? WHERE id=?")
        .run(now, o.id)
      this.emit("job", this.get(o.id))
    }
    return orphans.length
  }

  enqueue(type, input, { maxAttempts = 3, threadId = null, parentId = null } = {}) {
    const id = randomUUID().slice(0, 8)
    const now = this.now()
    this.db
      .prepare(
        `INSERT INTO jobs (id,type,status,input,attempts,max_attempts,run_after,thread_id,parent_id,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(id, type, "queued", JSON.stringify(input ?? {}), 0, maxAttempts, 0, threadId, parentId, now, now)
    const job = this.get(id)
    this.emit("job", job)
    return job
  }

  get(id) {
    const row = this.db.prepare("SELECT * FROM jobs WHERE id = ?").get(id)
    return row ? hydrate(row) : null
  }

  list({ status, limit = 50 } = {}) {
    const rows = status
      ? this.db
          .prepare("SELECT * FROM jobs WHERE status = ? ORDER BY created_at DESC LIMIT ?")
          .all(status, limit)
      : this.db
          .prepare("SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?")
          .all(limit)
    return rows.map(hydrate)
  }

  /** Jobs the tray cares about (in-flight + recently delivered). */
  active() {
    const rows = this.db
      .prepare(
        "SELECT * FROM jobs WHERE status IN ('queued','running') ORDER BY created_at ASC"
      )
      .all()
    return rows.map(hydrate)
  }

  /** Pull the next runnable job (queued and past its backoff window). */
  _next() {
    const now = this.now()
    const row = this.db
      .prepare(
        "SELECT * FROM jobs WHERE status='queued' AND run_after <= ? ORDER BY created_at ASC LIMIT 1"
      )
      .get(now)
    return row ? hydrate(row) : null
  }

  _setStatus(id, status, patch = {}) {
    const now = this.now()
    const sets = ["status = ?", "updated_at = ?"]
    const vals = [status, now]
    for (const [k, v] of Object.entries(patch)) {
      sets.push(`${k} = ?`)
      vals.push(v)
    }
    this.db.prepare(`UPDATE jobs SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id)
    const job = this.get(id)
    this.emit("job", job)
    return job
  }

  /**
   * Run exactly one queued job to completion (delivered or failed/requeued).
   * Returns the job, or null if nothing was runnable.
   */
  async runOne() {
    const job = this._next()
    if (!job) return null

    this._setStatus(job.id, "running", { attempts: job.attempts + 1 })
    const handler = this.handlers[job.type]

    try {
      if (!handler) throw new Error(`no handler for job type "${job.type}"`)
      const { prompt = "", runnerOpts = {} } = (await handler(job, { db: this.db })) ?? {}
      // Token-by-token streaming rides the SSE channel (PRD: "chat streaming
      // rides the same channel"). We forward each delta as a `token` event the
      // app wires to SSE; the Study renders the reply as it accumulates.
      const onToken = (delta) => {
        if (delta) this.emit("token", job, delta)
      }
      const out = await this.runner.run(prompt, {
        jobType: job.type,
        payload: job.input,
        threadId: job.threadId,
        onToken,
        ...runnerOpts,
      })

      // Single schema gate for all Codex JSON.
      const gated = gate(job.type, out.json)
      const result = gated.ok ? gated.value : out.json

      const delivered = this._setStatus(job.id, "delivered", {
        result: JSON.stringify(result ?? {}),
        thread_id: out.threadId ?? job.threadId,
        delivered_at: this.now(),
        error: null,
      })
      // Idempotent delivery side effects (materialize tasks, write artifact…).
      if (this.onDeliver) this.onDeliver(delivered, result)
      this.emit("delivered", delivered, result)
      return delivered
    } catch (err) {
      const attempts = job.attempts + 1
      if (attempts >= job.maxAttempts) {
        const failed = this._setStatus(job.id, "failed", { error: String(err.message ?? err) })
        this.emit("failed", failed, err)
        if (this.onDeliver) this.onDeliver(failed, null) // failures land on the Desk too
        return failed
      }
      // Exponential backoff, then requeue.
      const runAfter = this.now() + this.backoffBase * 2 ** (attempts - 1)
      const requeued = this._setStatus(job.id, "queued", {
        run_after: runAfter,
        error: String(err.message ?? err),
      })
      this.emit("retry", requeued, err)
      return requeued
    }
  }

  /** Drain the queue until no runnable job remains (respecting backoff). */
  async drain() {
    let ran = 0
    for (;;) {
      const job = await this.runOne()
      if (!job) break
      ran++
      if (ran > 1000) break // safety valve
    }
    return ran
  }

  /** Approve / bin a delivered artifact-bearing job. */
  approve(id) {
    const job = this.get(id)
    if (!job || job.status !== "delivered") return null
    return this._setStatus(id, "approved")
  }

  bin(id) {
    const job = this.get(id)
    if (!job) return null
    return this._setStatus(id, "binned")
  }

  /** Start the background loop (real server). Polls every `intervalMs`. */
  start(intervalMs = 250) {
    if (this._running) return
    this._running = true
    const loop = async () => {
      while (this._running) {
        try {
          const ran = await this.runOne()
          if (!ran) await sleep(intervalMs)
        } catch (err) {
          this.emit("error", err)
          await sleep(intervalMs)
        }
      }
    }
    this._loop = loop()
  }

  async stop() {
    this._running = false
    if (this._loop) await this._loop
  }
}

function hydrate(row) {
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    input: safeParse(row.input, {}),
    result: safeParse(row.result, null),
    error: row.error ?? null,
    threadId: row.thread_id ?? null,
    parentId: row.parent_id ?? null,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    runAfter: row.run_after,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deliveredAt: row.delivered_at ?? null,
  }
}

function safeParse(s, fallback) {
  if (s == null) return fallback
  try {
    return JSON.parse(s)
  } catch {
    return fallback
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}
