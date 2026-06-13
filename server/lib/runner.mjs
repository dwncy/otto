/**
 * The JobRunner interface — the single seam at the Codex SDK boundary.
 *
 * PRD constraint: the Codex runtime is slow (30-45s/turn) and needs local CLI
 * auth that is NOT available in CI/sandbox. So every Codex invocation goes
 * through a JobRunner. There are two implementations with the same contract:
 *
 *   - CodexRunner: the real thing, using @openai/codex-sdk.
 *   - FakeRunner:  deterministic, Codex-free. Used in tests AND as the
 *                  graceful-degradation fallback when Codex is unreachable.
 *
 * A runner exposes:
 *   run(prompt, { outputSchema, tier, threadId, onToken }) -> { json, threadId }
 *   available() -> Promise<boolean>   (health probe)
 *
 * Tiers (PRD Section 06): "interactive" (chat/parse, low effort, streamed),
 * "work" (delegations, workspace-write sandbox in OttoDesk), "night"
 * (reflection/plan/briefing, medium effort).
 */

import {
  parseBrainDump,
  pickNextAction,
  shrinkTask,
} from "./fallback.mjs"

/* ----------------------------- Codex (real) ----------------------------- */

export class CodexRunner {
  engine = "codex"
  #codex
  #threads = new Map()

  constructor(Codex, deskDir) {
    // Codex is injected so this module imports cleanly without the SDK present.
    this.deskDir = deskDir
    this.#codex = new Codex({
      config: { web_search: "cached", features: { image_generation: false } },
    })
  }

  async available() {
    // A real probe: actually run a trivial turn with a short timeout. Merely
    // starting a thread does NOT exercise the CLI auth, so it would report
    // "reachable" even in a sandbox with no credentials. We require a genuine
    // round trip (bounded) before declaring Codex usable.
    try {
      const thread = this.#codex.startThread({
        sandboxMode: "read-only",
        skipGitRepoCheck: true,
        modelReasoningEffort: "low",
      })
      const probe = thread.run("Reply with the single word: ok")
      const timeout = new Promise((_, rej) =>
        setTimeout(() => rej(new Error("probe timeout")), this.probeTimeoutMs ?? 8000)
      )
      await Promise.race([probe, timeout])
      return true
    } catch {
      return false
    }
  }

  #thread(tier, threadId) {
    if (threadId && this.#threads.has(threadId)) return this.#threads.get(threadId)
    const sandboxMode = tier === "work" ? "workspace-write" : "read-only"
    const modelReasoningEffort = tier === "interactive" ? "low" : "medium"
    const thread = this.#codex.startThread({
      sandboxMode,
      skipGitRepoCheck: true,
      modelReasoningEffort,
      webSearchMode: "cached",
      ...(tier === "work" && this.deskDir
        ? { workingDirectory: this.deskDir }
        : {}),
    })
    return thread
  }

  async run(prompt, opts = {}) {
    const { outputSchema, tier = "interactive", threadId, onToken } = opts
    const thread = this.#thread(tier, threadId)
    const turnOptions = outputSchema ? { outputSchema } : {}

    // Token-by-token streaming (PRD F5 / Story 24: "replies streamed
    // token-by-token via the SDK so it feels alive once it starts").
    //
    // The Codex SDK exposes streaming via `thread.runStreamed(input, opts)`,
    // which returns `{ events: AsyncGenerator<ThreadEvent> }`. The agent's prose
    // arrives as an `agent_message` ThreadItem whose `text` grows across
    // `item.updated` events; we diff successive snapshots to recover the delta
    // and forward it to `onToken`. The terminal `item.completed` (and
    // `turn.completed`) carry the final text, which we keep verbatim for the
    // schema-gated JSON. When `onToken` is absent we still drain the stream and
    // assemble the same final response, so the non-streaming path is unchanged.
    if (typeof thread.runStreamed === "function") {
      try {
        const { events } = await thread.runStreamed(prompt, turnOptions)
        let finalText = ""
        let lastEmitted = ""
        let resolvedThreadId = null
        for await (const ev of events) {
          if (ev?.type === "thread.started" && ev.thread_id) {
            resolvedThreadId = ev.thread_id
          } else if (
            (ev?.type === "item.updated" || ev?.type === "item.completed") &&
            ev.item?.type === "agent_message"
          ) {
            const text = ev.item.text ?? ""
            if (onToken && text.length > lastEmitted.length && text.startsWith(lastEmitted)) {
              onToken(text.slice(lastEmitted.length))
              lastEmitted = text
            } else if (onToken && text !== lastEmitted) {
              // Non-append rewrite (rare): emit the whole snapshot afresh.
              onToken(text)
              lastEmitted = text
            }
            if (ev.type === "item.completed") finalText = text
          } else if (ev?.type === "error") {
            throw new Error(ev.message ?? "codex stream error")
          } else if (ev?.type === "turn.failed") {
            throw new Error(ev.error?.message ?? "codex turn failed")
          }
        }
        const id = resolvedThreadId ?? thread.id ?? threadId ?? null
        if (id) this.#threads.set(id, thread)
        return {
          json: outputSchema && finalText ? JSON.parse(finalText) : null,
          text: finalText,
          threadId: id,
        }
      } catch (err) {
        // Streaming unavailable or failed mid-stream — fall through to the
        // plain awaited path so a degraded SDK still delivers a result.
        if (err instanceof SyntaxError) throw err
      }
    }

    const result = await thread.run(prompt, turnOptions)
    const id = result.threadId ?? thread.id ?? threadId ?? null
    if (id) this.#threads.set(id, thread)
    return {
      json: outputSchema ? JSON.parse(result.finalResponse) : null,
      text: result.finalResponse,
      threadId: id,
    }
  }
}

/* ----------------------------- Fake / fallback -------------------------- */

/**
 * Deterministic runner. Produces structurally valid output for every job type
 * using the v1 local heuristics. Optional `latencyMs` simulates Codex pace;
 * default 0 for fast tests. `failFor` lets tests force failures by job type.
 */
export class FakeRunner {
  engine = "fallback"
  constructor(opts = {}) {
    this.latencyMs = opts.latencyMs ?? 0
    this.failFor = new Set(opts.failFor ?? [])
    this.calls = []
    this.alwaysAvailable = opts.available ?? true
  }

  async available() {
    return this.alwaysAvailable
  }

  async run(prompt, opts = {}) {
    const { jobType, payload, onToken } = opts
    this.calls.push({ prompt, opts })
    if (this.latencyMs) await delay(this.latencyMs)
    if (jobType && this.failFor.has(jobType)) {
      throw new Error(`FakeRunner: forced failure for ${jobType}`)
    }
    const json = synthesize(jobType, payload, prompt)
    if (onToken && json?.text) {
      for (const tok of String(json.text).split(/(\s+)/)) onToken(tok)
    }
    return { json, text: json?.text ?? "", threadId: opts.threadId ?? "fake-thread" }
  }
}

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

/**
 * Synthesize a valid result for each job type from local heuristics, so the
 * whole app demonstrably works against the fallback with no Codex present.
 */
export function synthesize(jobType, payload = {}, prompt = "") {
  switch (jobType) {
    case "parse":
      return { tasks: parseBrainDump(payload.text ?? prompt) }
    case "pick":
      return pickNextAction(payload.tasks ?? [], payload.energy ?? "medium")
    case "shrink":
      return { tip: shrinkTask(payload.task ?? { kind: "quick" }) }
    case "delegation":
      return synthesizeDelegation(payload)
    case "plan":
      return synthesizePlan(payload)
    case "reflection":
      return synthesizeReflection(payload)
    case "briefing":
      return synthesizeBriefing(payload)
    case "chat":
      return synthesizeChat(payload)
    default:
      return { text: "" }
  }
}

function synthesizeDelegation({ delegationType = "draft", task = {} } = {}) {
  const title = task.title ?? "the task"
  const templates = {
    draft: {
      title: `Draft: ${title}`,
      body: `Hi there,\n\nFollowing up regarding ${title.toLowerCase()}. I wanted to confirm the details and propose next steps. Let me know what works.\n\nBest,\n[Your name]`,
      margin:
        "Drafted a neutral, warm tone. I assumed a professional relationship; adjust the salutation if it's closer than that. I have not sent anything — that's yours to do.",
    },
    research: {
      title: `Research brief: ${title}`,
      body: `## Summary\n\nA concise brief on ${title}.\n\n## Key points\n- Point one, the headline finding.\n- Point two, the caveat worth knowing.\n- Point three, the practical implication.\n\n## Recommendation\nProceed, but verify the figures before committing.`,
      margin:
        "Compiled from general knowledge — I couldn't reach the live web here, so treat figures as indicative and verify the specifics.",
    },
    outline: {
      title: `Outline: ${title}`,
      body: `# ${title}\n\n1. Opening — frame the problem.\n2. Context — why it matters now.\n3. Argument — the three load-bearing points.\n4. Evidence — what backs each point.\n5. Close — the ask and next step.`,
      margin:
        "A conventional five-part structure. I assumed a persuasive piece; if it's a report, we'd swap the close for findings.",
    },
    decompose: {
      title: `Breakdown: ${title}`,
      body: `${title} — broken into stairs, not a wall:\n\n1. Gather what you already have (15 min)\n2. Define what 'done' looks like (10 min)\n3. Do the smallest real piece (30 min)\n4. Review and fill the obvious gap (20 min)\n5. Final pass and file it (15 min)`,
      margin:
        "Estimates are deliberately generous — the first step is tiny on purpose. Reorder freely.",
    },
    brief: {
      title: `Meeting brief: ${title}`,
      body: `## Meeting brief: ${title}\n\n**Objective:** Decide and assign.\n\n**Talking points:**\n- Where things stand.\n- The decision needed today.\n- Risks to name out loud.\n\n**Desired outcome:** A clear owner and a date.`,
      margin:
        "I assumed you're chairing. If you're attending, I'd trim this to the two questions you most need answered.",
    },
  }
  const t = templates[delegationType] ?? templates.draft
  return { title: t.title, body: t.body, marginNote: t.margin }
}

function synthesizePlan({ tasks = [], events = [], date } = {}) {
  // Delegated to the pure planner so fake and real share post-validation.
  return {
    intro:
      "Here's the shape of the day. I've worked around what's fixed and put the heavy lifting where you're sharpest. Adjust freely — it's a plan, not a sentence.",
    blocks: [], // filled by planner.assemble; this is a structural stub
    _planInput: { tasks, events, date },
  }
}

function synthesizeReflection({ stats = [] } = {}) {
  const observations = []
  for (const s of stats) {
    if (s.kind === "estimate" && s.factor > 1.4) {
      observations.push({
        observation: `Your "${s.label}" tasks run about ${Math.round(
          s.factor * 100
        )}% of estimate — I'll pad them in the plan.`,
        kind: "estimate",
      })
    }
    if (s.kind === "recurrence") {
      observations.push({
        observation: `"${s.label}" recurs roughly every ${s.intervalDays} days — shall I schedule it?`,
        kind: "recurrence",
      })
    }
  }
  if (observations.length === 0) {
    observations.push({
      observation:
        "A quiet week in the ledger — not enough signal yet to draw a durable conclusion.",
      kind: "note",
    })
  }
  return { observations }
}

function synthesizeBriefing({ plan = {}, date } = {}) {
  const count = (plan.blocks ?? []).length
  const script = `Good morning. It's ${
    date ?? "today"
  }, and the study is in order. I've laid out ${count} block${
    count === 1 ? "" : "s"
  } for you. We open with the thing that matters most and protect your sharpest hours for it. Nothing is on fire that we haven't planned around. Coffee first — then the first block. I'll be in the study if you need me.`
  return { script }
}

function synthesizeChat({ message = "", tasks = [] } = {}) {
  // The fallback "conversational Otto": acknowledges, no tool actions unless a
  // trivially-parseable intent is present.
  const intents = []
  const m = message.toLowerCase()
  if (/^(add|create|capture)\b/.test(m)) {
    const title = message.replace(/^(add|create|capture)\s+(task\s+)?/i, "").trim()
    if (title) intents.push({ tool: "create_task", args: { title } })
  }
  const reply =
    intents.length > 0
      ? "Noted and filed. Consider it on the books."
      : `You said: "${message}". I'd act on this with full context once the real runtime is reachable; for now I've read it and made a note. Anything you'd like me to draft?`
  return { text: reply, intents }
}
