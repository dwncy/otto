/**
 * Job handlers: each job type = a prompt template + an output schema + a
 * delivery side-effect (renderer). Handlers build the prompt; the queue runs
 * the runner; the gate validates; the delivery hook materializes results.
 *
 * The Dossier context block is injected into plan/pick/delegation prompts
 * (PRD Section 06, "Dossier as prompt context, with budget").
 */

import { randomUUID } from "node:crypto"
import { writeFileSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import { buildContextBlock } from "./dossier-math.mjs"
import { buildFallbackPlan } from "./planner.mjs"
import { executeIntents } from "./tools.mjs"

const OTTO_VOICE = `You are Otto, a dry-witted, impeccably competent English chief of staff.
You serve self-employed professionals and ADHD brains. You are warm under the
formality, never preachy, never corporate. Keep prose short and quotable.`

function dossierContext(db) {
  const rows = db
    .prepare("SELECT observation, weight, confirmed_at, created_at FROM dossier WHERE status='confirmed'")
    .all()
  if (rows.length === 0) return ""
  const block = buildContextBlock(
    rows.map((r) => ({
      observation: r.observation,
      weight: r.weight,
      confirmedAt: r.confirmed_at,
      createdAt: r.created_at,
    }))
  )
  return block ? `\n\nWhat you know about this person (the Dossier):\n${block}\n` : ""
}

/* Output schemas (passed to Codex; the fake runner ignores them). */
export const SCHEMAS = {
  parse: {
    type: "object",
    properties: {
      tasks: {
        type: "array",
        items: {
          type: "object",
          properties: {
            title: { type: "string" },
            kind: { type: "string", enum: ["deep", "quick", "admin", "errand", "someday"] },
            energy: { type: "string", enum: ["low", "medium", "high"] },
            minutes: { type: "number" },
            due: { type: ["string", "null"] },
          },
          required: ["title", "kind", "energy", "minutes", "due"],
          additionalProperties: false,
        },
      },
    },
    required: ["tasks"],
    additionalProperties: false,
  },
  delegation: {
    type: "object",
    properties: {
      title: { type: "string" },
      body: { type: "string" },
      marginNote: { type: "string" },
    },
    required: ["title", "body", "marginNote"],
    additionalProperties: false,
  },
}

export function buildHandlers(db) {
  return {
    parse: async (job) => ({
      prompt: `${OTTO_VOICE}\n\nConvert this brain dump into structured tasks, one per distinct thought.\n\n"""${job.input.text ?? ""}"""`,
      runnerOpts: { outputSchema: SCHEMAS.parse, tier: "interactive" },
    }),

    pick: async (job) => ({
      prompt: `${OTTO_VOICE}${dossierContext(db)}\n\nPick exactly ONE task for someone with ${job.input.energy} energy.`,
      runnerOpts: { tier: "interactive" },
    }),

    shrink: async (job) => ({
      prompt: `${OTTO_VOICE}\n\nGive one tiny first step for: ${job.input.task?.title}`,
      runnerOpts: { tier: "interactive" },
    }),

    delegation: async (job) => ({
      prompt: `${OTTO_VOICE}${dossierContext(db)}\n\nDelegation type: ${job.input.delegationType}. Task: ${job.input.task?.title}. Produce the artifact and a margin note of your assumptions and flags.${job.input.revision ? `\n\nRevision requested: ${job.input.revision}` : ""}`,
      runnerOpts: { outputSchema: SCHEMAS.delegation, tier: "work" },
    }),

    plan: async (job) => ({
      prompt: `${OTTO_VOICE}${dossierContext(db)}\n\nCompose a time-blocked day plan for ${job.input.date}.`,
      runnerOpts: { tier: "night" },
    }),

    reflection: async () => ({
      prompt: `${OTTO_VOICE}\n\nRead the week's ledger and propose durable observations for confirmation.`,
      runnerOpts: { tier: "night" },
    }),

    briefing: async (job) => ({
      prompt: `${OTTO_VOICE}\n\nWrite a 60-90 second spoken briefing for ${job.input.date}.`,
      runnerOpts: { tier: "night" },
    }),

    chat: async (job) => ({
      prompt: `${OTTO_VOICE}${dossierContext(db)}\n\n${job.input.message}`,
      runnerOpts: { tier: "interactive", threadId: job.input.day },
    }),
  }
}

/**
 * Delivery side-effects: idempotent materialization of a delivered job's
 * result into the source of truth. Called once per delivery by the queue.
 */
export function buildOnDeliver(db, deskDir) {
  mkdirSync(deskDir, { recursive: true })

  return (job, result) => {
    switch (job.type) {
      case "parse":
        materializeTasks(db, result?.tasks ?? [])
        break
      case "delegation":
        writeArtifact(db, deskDir, job, result)
        break
      case "plan":
        materializePlan(db, job, result)
        break
      case "reflection":
        materializeObservations(db, result?.observations ?? [])
        break
      case "briefing":
        if (result?.script) db.prepare("INSERT OR REPLACE INTO kv (key,value) VALUES (?,?)").run(`briefing:${job.input.date}`, result.script)
        break
      case "chat":
        materializeChat(db, job, result)
        break
      default:
        break
    }
  }
}

function materializeTasks(db, tasks) {
  const insert = db.prepare(
    "INSERT INTO tasks (id,title,kind,energy,minutes,due,status,created_at) VALUES (?,?,?,?,?,?,?,?)"
  )
  const now = Date.now()
  const tx = db.transaction((rows) => {
    rows.forEach((t, i) => {
      if (!t.title) return
      insert.run(randomUUID().slice(0, 8), t.title, t.kind, t.energy, t.minutes, t.due ?? null, "inbox", now + i)
    })
  })
  tx(tasks)
}

function writeArtifact(db, deskDir, job, result) {
  const id = randomUUID().slice(0, 8)
  const failed = job.status === "failed"
  const title = failed
    ? `Unfinished: ${job.input.task?.title ?? "task"}`
    : result?.title ?? `Draft: ${job.input.task?.title ?? "task"}`
  const marginNote = failed
    ? "I couldn't finish this one — the runtime was unreachable. Here's how far I got; hand it back when you'd like me to try again."
    : result?.marginNote ?? ""
  const body = failed ? job.error ?? "(no output)" : result?.body ?? ""
  const fname = `${id}-${slug(title)}.md`
  const path = join(deskDir, fname)
  writeFileSync(path, `# ${title}\n\n${body}\n\n---\n> ${marginNote}\n`)
  db.prepare(
    "INSERT INTO artifacts (id,job_id,type,title,path,margin_note,status,created_at) VALUES (?,?,?,?,?,?,?,?)"
  ).run(id, job.id, job.input.delegationType ?? "draft", title, path, marginNote, failed ? "failed" : "delivered", Date.now())
}

function materializePlan(db, job, result) {
  const date = job.input.date
  // If the runner returned empty blocks (the fake stub), build a real plan
  // deterministically from the planner so the fallback path produces a usable plan.
  let blocks = result?.blocks ?? []
  let intro = result?.intro ?? ""
  if (!blocks.length && job.input.planInput) {
    const built = buildFallbackPlan(job.input.planInput)
    blocks = built.blocks
    intro = intro || built.intro
  }
  const now = Date.now()
  db.prepare(
    "INSERT OR REPLACE INTO plans (date,blocks,intro,created_at,updated_at) VALUES (?,?,?,COALESCE((SELECT created_at FROM plans WHERE date=?),?),?)"
  ).run(date, JSON.stringify(blocks), intro, date, now, now)
}

function materializeObservations(db, observations) {
  const insert = db.prepare(
    "INSERT INTO dossier (id,observation,kind,status,provenance,weight,created_at) VALUES (?,?,?,?,?,?,?)"
  )
  const now = Date.now()
  for (const o of observations) {
    if (!o.observation) continue
    insert.run(randomUUID().slice(0, 8), o.observation, o.kind ?? "note", "proposed", `reflection ${new Date(now).toISOString()}`, 1, now)
  }
}

function materializeChat(db, job, result) {
  // Otto's prose and Otto's actions are separate, auditable parts of one reply.
  const intents = Array.isArray(result?.intents) ? result.intents : []
  const actions = intents.length ? executeIntents(db, intents, "study") : []
  db.prepare("INSERT INTO chat (id,day,role,text,actions,created_at) VALUES (?,?,?,?,?,?)").run(
    randomUUID().slice(0, 8),
    job.input.day,
    "otto",
    result?.text ?? "",
    JSON.stringify(actions),
    Date.now()
  )
}

function slug(s) {
  return String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40)
}
