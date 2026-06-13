/**
 * Otto v2 server boot.
 *
 * Builds the app with the real CodexRunner when the Codex CLI is reachable, and
 * transparently falls back to the FakeRunner (the graceful-degradation engine)
 * when it is not — which is the case in CI and this sandbox, where Codex CLI
 * auth is unavailable. Either way the app boots, creates the SQLite DB, and
 * serves the same API.
 */

import { resolve } from "node:path"
import { createApp, buildPlanInput } from "./lib/app.mjs"
import { CodexRunner, FakeRunner } from "./lib/runner.mjs"
import { Scheduler } from "./lib/scheduler.mjs"
import { Telegram, formatPlanMessage, formatNudgeMessage } from "./lib/telegram.mjs"
import { syncFeeds } from "./lib/ics.mjs"

const PORT = process.env.PORT || 8787
const DESK = resolve(process.env.OTTO_DESK ?? "./OttoDesk")

async function pickRunner() {
  const latency = Number(process.env.OTTO_FAKE_LATENCY_MS ?? 0)

  // Explicit override (used in CI/sandbox and the demo): force the fallback
  // engine without paying the Codex probe timeout.
  if (process.env.OTTO_ENGINE === "fallback") {
    console.log("[otto] engine: fallback (forced via OTTO_ENGINE)")
    return new FakeRunner({ latencyMs: latency })
  }

  // Otherwise try the real Codex runtime, with a bounded probe that actually
  // exercises CLI auth. When it's unreachable (this sandbox), fall back.
  try {
    const { Codex } = await import("@openai/codex-sdk")
    const runner = new CodexRunner(Codex, DESK)
    if (await runner.available()) {
      console.log("[otto] engine: codex (real runtime reachable)")
      return runner
    }
    console.log("[otto] codex runtime unreachable — using fallback engine")
  } catch (err) {
    console.log("[otto] codex sdk unavailable — using fallback engine:", err.message)
  }
  return new FakeRunner({ latencyMs: latency })
}

async function main() {
  const runner = await pickRunner()
  const { app, queue, db, hub } = createApp({ runner, deskDir: DESK })

  // Recover orphaned jobs (PRD: kill the server mid-job → job resumes).
  const recovered = queue.recover()
  if (recovered) console.log(`[otto] recovered ${recovered} in-flight job(s) after restart`)

  queue.start()

  // Telegram: capture from anywhere; gates cleanly when no token configured.
  const telegram = new Telegram({
    onMessage: async (text) => {
      queue.enqueue("parse", { text })
      await telegram.send("Filed. I'll have it structured shortly.")
    },
  })
  if (telegram.enabled) {
    telegram.start()
    console.log("[otto] telegram: long-polling")
  } else {
    console.log("[otto] telegram: disabled (no TELEGRAM_BOT_TOKEN)")
  }

  // Deliver morning plan + briefing to Telegram when they're produced (PRD F4/F5,
  // Story 20). Gates to a no-op when no bot token is configured.
  queue.on("delivered", (job, result) => {
    if (!telegram.enabled) return
    if (job.type === "briefing" && result?.script) {
      telegram.send(`Morning Post:\n\n${result.script}`)
    }
    if (job.type === "plan") {
      // The runner result may carry only a stub (fallback); the real, assembled
      // plan is materialized to the DB by the delivery hook. Read it back.
      const date = job.input?.date
      const row = date ? db.prepare("SELECT * FROM plans WHERE date=?").get(date) : null
      const plan = row ? { blocks: JSON.parse(row.blocks), intro: row.intro } : result ?? {}
      telegram.send(formatPlanMessage(plan, date))
    }
  })

  // Scheduler: morning plan, nightly reflection, calendar polling, catch-up.
  const feeds = () => {
    const row = db.prepare("SELECT value FROM kv WHERE key='feeds'").get()
    return row ? JSON.parse(row.value) : []
  }
  const scheduler = new Scheduler({
    db,
    enqueuePlan: (date) => {
      queue.enqueue("plan", { date, planInput: buildPlanInput(db, date) })
      queue.enqueue("briefing", { date })
    },
    enqueueReflection: () => queue.enqueue("reflection", {}),
    syncCalendar: () => syncFeeds(db, feeds()),
    // Gentle nudge for a looming plan block (PRD F4). Gated on Telegram being
    // configured; Pillar 2 — only ever the user's own chat, no third parties.
    nudge: (block) => {
      if (!telegram.enabled) return
      telegram.send(formatNudgeMessage(block))
    },
  })
  scheduler.start()

  // Static client (production build), if present.
  app.use(express.static?.("dist") ?? ((_q, _s, n) => n()))

  app.listen(PORT, () => {
    console.log(`[otto] v2 listening on http://localhost:${PORT}`)
  })
}

// express is needed for static serving above; import lazily to keep app.mjs the
// single source of the express dependency.
import express from "express"

main().catch((err) => {
  console.error("[otto] fatal:", err)
  process.exit(1)
})
