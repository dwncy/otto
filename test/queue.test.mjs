/**
 * The job queue suite — the highest-value tests (PRD Section 08).
 * State-machine transitions, persistence across process restart, retry/backoff,
 * idempotent delivery, SSE emission. Codex faked at the SDK boundary.
 */

import { describe, it, expect, beforeEach } from "vitest"
import { openDb } from "../server/lib/db.mjs"
import { JobQueue } from "../server/lib/queue.mjs"
import { FakeRunner } from "../server/lib/runner.mjs"

function makeQueue(opts = {}) {
  const db = openDb(":memory:")
  const runner = opts.runner ?? new FakeRunner()
  const handlers = {
    parse: async () => ({ prompt: "x", runnerOpts: {} }),
    pick: async () => ({ prompt: "x" }),
    boom: async () => ({ prompt: "x" }),
    ...opts.handlers,
  }
  const queue = new JobQueue(db, runner, { handlers, backoffBase: 10, ...opts.queueOpts })
  return { db, runner, queue }
}

describe("job queue state machine", () => {
  it("enqueues a job in 'queued'", () => {
    const { queue } = makeQueue()
    const job = queue.enqueue("parse", { text: "buy milk" })
    expect(job.status).toBe("queued")
    expect(job.type).toBe("parse")
  })

  it("transitions queued -> running -> delivered", async () => {
    const { queue } = makeQueue()
    queue.enqueue("parse", { text: "call the dentist tomorrow" })
    const job = await queue.runOne()
    expect(job.status).toBe("delivered")
    expect(job.result.tasks.length).toBeGreaterThan(0)
  })

  it("materializes parse results via onDeliver", async () => {
    const db = openDb(":memory:")
    const delivered = []
    const queue = new JobQueue(db, new FakeRunner(), {
      handlers: { parse: async () => ({ prompt: "" }) },
      onDeliver: (job, result) => delivered.push(result),
    })
    queue.enqueue("parse", { text: "write proposal; email sarah" })
    await queue.runOne()
    expect(delivered).toHaveLength(1)
    expect(delivered[0].tasks.length).toBe(2)
  })
})

describe("retry and backoff", () => {
  it("requeues with backoff on failure, then fails after max attempts", async () => {
    const { queue } = makeQueue({
      runner: new FakeRunner({ failFor: ["boom"] }),
      queueOpts: { now: makeClock() },
    })
    const job = queue.enqueue("boom", {}, { maxAttempts: 2 })

    // First run: fails, requeues with backoff.
    let after = await queue.runOne()
    expect(after.status).toBe("queued")
    expect(after.attempts).toBe(1)
    expect(after.runAfter).toBeGreaterThan(0)

    // Not runnable yet (backoff window) — runOne returns null.
    const blocked = await queue.runOne()
    expect(blocked).toBeNull()

    // Advance the clock past backoff; second attempt fails permanently.
    queue.now = () => 1e12
    after = await queue.runOne()
    expect(after.status).toBe("failed")
    expect(after.attempts).toBe(2)
    expect(after.error).toMatch(/forced failure/)
  })

  it("recovers from a transient failure when the runner later succeeds", async () => {
    const runner = new FakeRunner({ failFor: ["parse"] })
    const { queue } = makeQueue({ runner, queueOpts: { now: () => Date.now() } })
    queue.enqueue("parse", { text: "buy milk" }, { maxAttempts: 5 })
    let job = await queue.runOne()
    expect(job.status).toBe("queued")
    // Heal the runner; advance clock past backoff.
    runner.failFor.clear()
    queue.now = () => Date.now() + 10_000
    job = await queue.runOne()
    expect(job.status).toBe("delivered")
  })
})

describe("persistence across restart", () => {
  it("reclaims orphaned 'running' jobs and re-runs them", async () => {
    const db = openDb(":memory:")
    // Simulate a job left mid-flight when the process died.
    const now = Date.now()
    db.prepare(
      "INSERT INTO jobs (id,type,status,input,attempts,max_attempts,run_after,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)"
    ).run("stuck01", "parse", "running", JSON.stringify({ text: "call mum" }), 1, 3, 0, now, now)

    // New process boots, builds a queue over the SAME db, recovers.
    const queue = new JobQueue(db, new FakeRunner(), {
      handlers: { parse: async () => ({ prompt: "" }) },
    })
    const reclaimed = queue.recover()
    expect(reclaimed).toBe(1)
    expect(queue.get("stuck01").status).toBe("queued")

    const job = await queue.runOne()
    expect(job.status).toBe("delivered")
  })

  it("a delivered job survives a fresh queue over the same db", async () => {
    const db = openDb(":memory:")
    const q1 = new JobQueue(db, new FakeRunner(), { handlers: { parse: async () => ({ prompt: "" }) } })
    const job = q1.enqueue("parse", { text: "buy milk" })
    await q1.runOne()

    const q2 = new JobQueue(db, new FakeRunner(), { handlers: {} })
    expect(q2.get(job.id).status).toBe("delivered")
  })
})

describe("idempotent delivery", () => {
  it("delivers a job's result exactly once", async () => {
    const db = openDb(":memory:")
    let deliveries = 0
    const queue = new JobQueue(db, new FakeRunner(), {
      handlers: { parse: async () => ({ prompt: "" }) },
      onDeliver: (job) => { if (job.status === "delivered") deliveries++ },
    })
    queue.enqueue("parse", { text: "buy milk" })
    await queue.drain()
    await queue.drain() // draining again must not re-deliver
    expect(deliveries).toBe(1)
  })
})

describe("SSE emission", () => {
  it("emits job transitions and a delivered event", async () => {
    const { queue } = makeQueue()
    const events = []
    queue.on("job", (j) => events.push(["job", j.status]))
    queue.on("delivered", () => events.push(["delivered"]))
    queue.enqueue("parse", { text: "buy milk" })
    await queue.runOne()
    const statuses = events.map((e) => e.join(":"))
    expect(statuses).toContain("job:queued")
    expect(statuses).toContain("job:running")
    expect(statuses).toContain("job:delivered")
    expect(statuses).toContain("delivered")
  })
})

describe("approve / bin", () => {
  it("approves only delivered jobs", async () => {
    const { queue } = makeQueue()
    const job = queue.enqueue("parse", { text: "buy milk" })
    expect(queue.approve(job.id)).toBeNull() // still queued
    await queue.runOne()
    expect(queue.approve(job.id).status).toBe("approved")
  })
})

function makeClock() {
  let t = 1000
  return () => t
}
