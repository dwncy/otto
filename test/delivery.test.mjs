/**
 * Delivery & streaming suite (PRD F4/F5, Story 20/24):
 *   - chat replies emit token deltas through the queue (the seam the app wires
 *     to the `chat-token` SSE event so the Study reply accumulates live).
 *   - the day plan is delivered to Telegram, formatted in Otto's voice, and
 *     gates to a no-op without a bot token.
 *   - the scheduler fires a gentle nudge for a looming plan block, once.
 *
 * Per the PRD testing rules we assert on behavior (events fired, send called,
 * gating), not on prompt strings or internal shapes.
 */

import { describe, it, expect } from "vitest"
import { openDb } from "../server/lib/db.mjs"
import { JobQueue } from "../server/lib/queue.mjs"
import { FakeRunner } from "../server/lib/runner.mjs"
import { Scheduler } from "../server/lib/scheduler.mjs"
import { Telegram, formatPlanMessage } from "../server/lib/telegram.mjs"

function makeQueue(handlers) {
  const db = openDb(":memory:")
  const queue = new JobQueue(db, new FakeRunner(), { handlers, backoffBase: 10 })
  return { db, queue }
}

describe("chat token streaming (the SSE seam)", () => {
  it("emits token deltas while running a chat job", async () => {
    const { queue } = makeQueue({
      chat: async (job) => ({ prompt: "", runnerOpts: { payload: job.input } }),
    })
    const tokens = []
    queue.on("token", (job, delta) => {
      if (job.type === "chat") tokens.push(delta)
    })
    queue.enqueue("chat", { message: "what does my week look like", day: "2026-06-13", tasks: [] })
    await queue.runOne()
    expect(tokens.length).toBeGreaterThan(0)
    // The concatenated deltas reconstruct the reply that lands in history.
    expect(tokens.join("").trim().length).toBeGreaterThan(0)
  })
})

describe("plan delivery to Telegram", () => {
  it("calls send with a formatted plan when a token is configured", async () => {
    const sent = []
    const telegram = new Telegram({
      token: "fake-token",
      chatId: "123",
      fetchImpl: async (url) => {
        sent.push(url)
        return { ok: true, json: async () => ({ ok: true }) }
      },
    })
    const plan = { intro: "Here's the shape of the day.", blocks: [{ start: "09:00", end: "10:00", title: "Deep work" }] }
    const msg = formatPlanMessage(plan, "2026-06-13")
    expect(msg).toContain("Deep work")
    const ok = await telegram.send(msg)
    expect(ok).toBe(true)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain("sendMessage")
  })

  it("no-ops cleanly when no bot token is configured", async () => {
    let called = false
    const telegram = new Telegram({
      token: undefined,
      chatId: undefined,
      fetchImpl: async () => {
        called = true
        return { ok: true, json: async () => ({}) }
      },
    })
    expect(telegram.enabled).toBe(false)
    const ok = await telegram.send(formatPlanMessage({ blocks: [] }, "2026-06-13"))
    expect(ok).toBe(false)
    expect(called).toBe(false)
  })
})

describe("gentle nudges", () => {
  function seedPlan(db, date, blocks) {
    const ts = Date.now()
    db.prepare(
      "INSERT OR REPLACE INTO plans (date,blocks,intro,created_at,updated_at) VALUES (?,?,?,?,?)"
    ).run(date, JSON.stringify(blocks), "", ts, ts)
  }

  it("fires a nudge for a block inside the lead window, exactly once", () => {
    const db = openDb(":memory:")
    const date = "2026-06-13"
    seedPlan(db, date, [{ start: "09:00", end: "10:00", title: "Deep work" }])
    const nudged = []
    // now = 08:57, lead window 5 min → 09:00 block is looming.
    const now = new Date("2026-06-13T08:57:00")
    const scheduler = new Scheduler({ db, now: () => now, nudge: (b) => nudged.push(b), nudgeLeadMin: 5 })
    scheduler.nudgeTick()
    scheduler.nudgeTick() // idempotent: still one
    expect(nudged).toHaveLength(1)
    expect(nudged[0].title).toBe("Deep work")
  })

  it("does not nudge blocks outside the lead window", () => {
    const db = openDb(":memory:")
    const date = "2026-06-13"
    seedPlan(db, date, [{ start: "11:00", end: "12:00", title: "Later" }])
    const nudged = []
    const now = new Date("2026-06-13T08:57:00")
    const scheduler = new Scheduler({ db, now: () => now, nudge: (b) => nudged.push(b), nudgeLeadMin: 5 })
    scheduler.nudgeTick()
    expect(nudged).toHaveLength(0)
  })

  it("is a no-op when nudge sink is unset (Telegram unconfigured)", () => {
    const db = openDb(":memory:")
    seedPlan(db, "2026-06-13", [{ start: "09:00", end: "10:00", title: "Deep work" }])
    const now = new Date("2026-06-13T08:57:00")
    const scheduler = new Scheduler({ db, now: () => now, nudgeLeadMin: 5 })
    // Default nudge sink is a no-op; tick must not throw.
    expect(() => scheduler.nudgeTick()).not.toThrow()
  })
})
