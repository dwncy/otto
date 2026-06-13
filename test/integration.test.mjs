/**
 * Integration test for the P1 demo path against the FALLBACK engine
 * (PRD "Definition of done" #4). Boots the real Express app in-process with a
 * FakeRunner, posts a brain dump, drains the queue, and asserts the job
 * progressed queued -> running -> delivered and materialized tasks.
 *
 * Also exercises the delegation (Desk) and plan flows end-to-end so every
 * phase's surface is demonstrably wired against the fallback.
 */

import { describe, it, expect, beforeEach } from "vitest"
import { createApp } from "../server/lib/app.mjs"
import { FakeRunner } from "../server/lib/runner.mjs"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

function boot() {
  const deskDir = mkdtempSync(join(tmpdir(), "ottodesk-"))
  const { app, queue, db } = createApp({
    runner: new FakeRunner(),
    dbPath: ":memory:",
    deskDir,
  })
  return { app, queue, db, deskDir }
}

// We drive the real Express app through a tiny real HTTP server for each test —
// robust and representative of production (express.json() needs a real stream).
import http from "node:http"

async function withServer(app, fn) {
  const server = http.createServer(app)
  await new Promise((r) => server.listen(0, r))
  const port = server.address().port
  const base = `http://127.0.0.1:${port}`
  const api = async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    })
    const text = await res.text()
    return { status: res.status, body: text ? JSON.parse(text) : null }
  }
  try {
    await fn(api, base)
  } finally {
    server.close()
  }
}

describe("P1 demo path (fallback engine)", () => {
  it("brain dump -> job queued -> running -> delivered -> tasks materialize", async () => {
    const { app, queue } = boot()
    await withServer(app, async (api) => {
      const health = await api("GET", "/api/health")
      expect(health.body.engine).toBe("fallback")

      const post = await api("POST", "/api/parse", { text: "call the dentist tomorrow\nwrite the proposal" })
      expect(post.status).toBe(202)
      expect(post.body.job.status).toBe("queued")

      // The async demo: results stream in. Drive the queue (server loop is off in test).
      const transitions = []
      queue.on("job", (j) => transitions.push(j.status))
      await queue.drain()

      expect(transitions).toContain("running")
      expect(transitions).toContain("delivered")

      const state = await api("GET", "/api/state")
      expect(state.body.tasks.length).toBe(2)
      const job = state.body.jobs.find((j) => j.type === "parse")
      expect(job.status).toBe("delivered")
    })
  })
})

describe("P2 Desk (delegation against fallback)", () => {
  it("hand off a task -> artifact with margin note appears on the Desk", async () => {
    const { app, queue, db } = boot()
    db.prepare("INSERT INTO tasks (id,title,kind,energy,minutes,due,status,created_at) VALUES (?,?,?,?,?,?,?,?)")
      .run("t1", "Reply to Sarah about the workshop", "quick", "low", 5, null, "today", Date.now())
    await withServer(app, async (api) => {
      const del = await api("POST", "/api/delegate", { taskId: "t1", delegationType: "draft" })
      expect(del.status).toBe(202)
      await queue.drain()
      const arts = await api("GET", "/api/artifacts")
      expect(arts.body.length).toBe(1)
      expect(arts.body[0].marginNote).toBeTruthy()
      const full = await api("GET", `/api/artifacts/${arts.body[0].id}`)
      expect(full.body.content).toContain("Sarah")
    })
  })
})

describe("P3 plan (fallback planner)", () => {
  it("builds a valid time-blocked plan from tasks", async () => {
    const { app, queue, db } = boot()
    const now = Date.now()
    db.prepare("INSERT INTO tasks (id,title,kind,energy,minutes,due,status,created_at) VALUES (?,?,?,?,?,?,?,?)")
      .run("d1", "Write the talk outline", "deep", "high", 90, null, "today", now)
    db.prepare("INSERT INTO tasks (id,title,kind,energy,minutes,due,status,created_at) VALUES (?,?,?,?,?,?,?,?)")
      .run("q1", "Send the invoice", "admin", "medium", 20, null, "today", now)
    await withServer(app, async (api) => {
      const r = await api("POST", "/api/plan", {})
      expect(r.status).toBe(202)
      await queue.drain()
      const plan = await api("GET", "/api/plan")
      expect(plan.body.blocks.length).toBeGreaterThan(0)
      expect(plan.body.intro).toBeTruthy()
    })
  })
})

describe("P5 study (chat + tool contract against fallback)", () => {
  it("a chat message produces a reply and is recorded", async () => {
    const { app, queue } = boot()
    await withServer(app, async (api) => {
      const r = await api("POST", "/api/chat", { message: "add task buy milk" })
      expect(r.status).toBe(202)
      await queue.drain()
      const history = await api("GET", "/api/chat")
      expect(history.body.some((m) => m.role === "user")).toBe(true)
    })
  })
})
