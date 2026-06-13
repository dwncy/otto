import express from "express"
import { Codex } from "@openai/codex-sdk"

const PORT = process.env.PORT || 8787

const app = express()
app.use(express.json({ limit: "256kb" }))

const codex = new Codex({
  config: {
    web_search: "cached",
    features: { image_generation: false },
  },
})

/** One fresh read-only thread per request; Otto's calls are stateless. */
async function askCodex(prompt, outputSchema) {
  const thread = codex.startThread({
    sandboxMode: "read-only",
    skipGitRepoCheck: true,
    modelReasoningEffort: "low",
    webSearchMode: "cached",
  })
  const result = await thread.run(prompt, { outputSchema })
  return JSON.parse(result.finalResponse)
}

function todayContext() {
  const now = new Date()
  const pad = (n) => String(n).padStart(2, "0")
  const iso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  const weekday = now.toLocaleDateString("en-US", { weekday: "long" })
  return `Today is ${weekday}, ${iso} (local time).`
}

const OTTO_VOICE = `You are Otto, a dry-witted, impeccably competent English chief of staff.
You serve self-employed professionals and ADHD brains. You are warm under the
formality, never preachy, never corporate. Keep prose short and quotable.`

/* ----------------------------- schemas ---------------------------- */

const TASK_PROPS = {
  title: { type: "string", description: "Cleaned up task title, sentence case, no trailing punctuation" },
  kind: { type: "string", enum: ["deep", "quick", "admin", "errand", "someday"] },
  energy: { type: "string", enum: ["low", "medium", "high"] },
  minutes: { type: "number", description: "Realistic estimate in minutes" },
  due: {
    type: ["string", "null"],
    description: "Due date as YYYY-MM-DD if the text implies one, else null",
  },
}

const PARSE_SCHEMA = {
  type: "object",
  properties: {
    tasks: {
      type: "array",
      items: {
        type: "object",
        properties: TASK_PROPS,
        required: Object.keys(TASK_PROPS),
        additionalProperties: false,
      },
    },
  },
  required: ["tasks"],
  additionalProperties: false,
}

const NEXT_ACTION_SCHEMA = {
  type: "object",
  properties: {
    taskId: { type: ["string", "null"], description: "id of the chosen task, or null if no candidates" },
    pitch: {
      type: "string",
      description: "1-2 sentences in Otto's voice: why this task, why now, how long it takes",
    },
    reasons: { type: "array", items: { type: "string" } },
  },
  required: ["taskId", "pitch", "reasons"],
  additionalProperties: false,
}

const SHRINK_SCHEMA = {
  type: "object",
  properties: {
    tip: {
      type: "string",
      description: "One tiny, concrete, do-it-in-2-minutes first step, in Otto's voice",
    },
  },
  required: ["tip"],
  additionalProperties: false,
}

/* ---------------------------- endpoints --------------------------- */

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, engine: "codex" })
})

app.post("/api/parse", async (req, res) => {
  const { text } = req.body ?? {}
  if (typeof text !== "string" || !text.trim()) {
    return res.status(400).json({ error: "text is required" })
  }
  try {
    const out = await askCodex(
      `${OTTO_VOICE}

${todayContext()}

A client just emptied their head into a brain-dump box. Convert it into
structured tasks. Rules:
- One task per distinct thought. Split lines that contain two unrelated actions.
- kind: "deep" = focused creative/analytical work, "quick" = a message/call
  under ~15 min, "admin" = paperwork/finance/logistics, "errand" = requires
  leaving the house or buying something, "someday" = an idea or aspiration
  with no commitment yet.
- energy is what the task demands of the person, not its importance.
- due: infer from phrases like "tomorrow", "by friday", "asap" (asap = today).
  Use null when nothing is implied. Never invent deadlines.
- Keep titles faithful to the user's words, just cleaned up.

Brain dump:
"""
${text}
"""`,
      PARSE_SCHEMA
    )
    res.json({ engine: "codex", tasks: out.tasks })
  } catch (err) {
    console.error("[parse]", err)
    res.status(502).json({ error: String(err?.message ?? err) })
  }
})

app.post("/api/next-action", async (req, res) => {
  const { tasks, energy } = req.body ?? {}
  if (!Array.isArray(tasks)) {
    return res.status(400).json({ error: "tasks array is required" })
  }
  try {
    const out = await askCodex(
      `${OTTO_VOICE}

${todayContext()}

The client asks: "What should I do right now?" Their current energy level is
"${energy}". Pick exactly ONE task from the candidates below. Weigh: overdue
and due-today first; match the task's energy demand to their current energy
(never hand a high-energy task to a low-energy person); when energy is low,
prefer a quick win to build momentum; when energy is high, protect it for
deep work. If the list is empty, return taskId null.

Candidates (JSON):
${JSON.stringify(tasks, null, 2)}`,
      NEXT_ACTION_SCHEMA
    )
    res.json({ engine: "codex", ...out })
  } catch (err) {
    console.error("[next-action]", err)
    res.status(502).json({ error: String(err?.message ?? err) })
  }
})

app.post("/api/shrink", async (req, res) => {
  const { task } = req.body ?? {}
  if (!task?.title) {
    return res.status(400).json({ error: "task is required" })
  }
  try {
    const out = await askCodex(
      `${OTTO_VOICE}

The client is stuck on this task and frozen by its size:
${JSON.stringify(task)}

Give ONE tiny first step that takes under two minutes and lowers the
activation energy. Be concrete and specific to this exact task — name the
file, the person, the sentence to type. Permission to be imperfect is part
of the trick.`,
      SHRINK_SCHEMA
    )
    res.json({ engine: "codex", tip: out.tip })
  } catch (err) {
    console.error("[shrink]", err)
    res.status(502).json({ error: String(err?.message ?? err) })
  }
})

app.listen(PORT, () => {
  console.log(`[otto] codex proxy listening on http://localhost:${PORT}`)
})
