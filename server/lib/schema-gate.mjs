/**
 * The schema gate (PRD Section 06): one validation/repair gate that ALL Codex
 * JSON passes through. Codex sometimes returns slightly-off shapes (missing
 * fields, wrong types, strings where numbers belong). Rather than scatter
 * defensive parsing everywhere, every job result is repaired here against a
 * known shape. Golden-file tests guard the contract.
 *
 * Repair philosophy: coerce when we safely can, drop what we can't, never
 * throw on a recoverable shape. Returns { ok, value, repairs }.
 */

const KINDS = ["deep", "quick", "admin", "errand", "someday"]
const ENERGIES = ["low", "medium", "high"]

function asString(v, fallback = "") {
  if (typeof v === "string") return v
  if (v == null) return fallback
  return String(v)
}

function asNumber(v, fallback = 0) {
  if (typeof v === "number" && Number.isFinite(v)) return v
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

function oneOf(v, allowed, fallback) {
  return allowed.includes(v) ? v : fallback
}

function repairTask(raw, repairs) {
  const t = raw ?? {}
  const out = {
    title: asString(t.title).trim(),
    kind: oneOf(t.kind, KINDS, "quick"),
    energy: oneOf(t.energy, ENERGIES, "medium"),
    minutes: Math.max(1, Math.min(600, Math.round(asNumber(t.minutes, 15)))),
    due: t.due == null || t.due === "" ? null : asString(t.due),
  }
  if (out.kind !== t.kind) repairs.push("task.kind coerced")
  if (out.energy !== t.energy) repairs.push("task.energy coerced")
  if (typeof t.minutes !== "number") repairs.push("task.minutes coerced")
  return out
}

const REPAIRERS = {
  parse(raw, repairs) {
    let tasks = raw?.tasks
    if (!Array.isArray(tasks)) {
      tasks = Array.isArray(raw) ? raw : []
      repairs.push("parse.tasks was not an array")
    }
    return { tasks: tasks.map((t) => repairTask(t, repairs)).filter((t) => t.title) }
  },

  pick(raw, repairs) {
    const r = raw ?? {}
    return {
      taskId: r.taskId == null ? null : asString(r.taskId),
      pitch: asString(r.pitch),
      reasons: Array.isArray(r.reasons) ? r.reasons.map((x) => asString(x)) : [],
    }
  },

  shrink(raw) {
    return { tip: asString(raw?.tip) }
  },

  delegation(raw, repairs) {
    const r = raw ?? {}
    const out = {
      title: asString(r.title).trim() || "Untitled draft",
      body: asString(r.body),
      marginNote: asString(r.marginNote ?? r.margin_note),
    }
    if (!r.title) repairs.push("delegation.title defaulted")
    return out
  },

  plan(raw, repairs) {
    const r = raw ?? {}
    const blocks = Array.isArray(r.blocks) ? r.blocks : []
    if (!Array.isArray(r.blocks)) repairs.push("plan.blocks was not an array")
    return {
      intro: asString(r.intro),
      blocks: blocks.map((b) => ({
        start: asString(b?.start),
        end: asString(b?.end),
        title: asString(b?.title),
        taskId: b?.taskId == null ? null : asString(b.taskId),
        kind: oneOf(b?.kind, [...KINDS, "event", "break"], "quick"),
        why: asString(b?.why),
      })),
      _planInput: r._planInput,
    }
  },

  reflection(raw, repairs) {
    const r = raw ?? {}
    let obs = r.observations
    if (!Array.isArray(obs)) {
      obs = []
      repairs.push("reflection.observations was not an array")
    }
    return {
      observations: obs
        .map((o) => ({
          observation: asString(o?.observation).trim(),
          kind: oneOf(o?.kind, ["energy", "estimate", "recurrence", "flake", "note"], "note"),
        }))
        .filter((o) => o.observation),
    }
  },

  briefing(raw) {
    return { script: asString(raw?.script) }
  },

  chat(raw, repairs) {
    const r = raw ?? {}
    let intents = r.intents
    if (!Array.isArray(intents)) {
      intents = []
      if (r.intents != null) repairs.push("chat.intents was not an array")
    }
    return {
      text: asString(r.text),
      intents: intents
        .filter((i) => i && typeof i.tool === "string")
        .map((i) => ({ tool: i.tool, args: i.args ?? {} })),
    }
  },
}

/**
 * Validate & repair a Codex JSON result for a given job type.
 * @returns {{ ok: boolean, value: object, repairs: string[] }}
 */
export function gate(jobType, raw) {
  const repairs = []
  const repairer = REPAIRERS[jobType]
  if (!repairer) {
    return { ok: false, value: raw, repairs: [`no gate for job type "${jobType}"`] }
  }
  try {
    const value = repairer(raw, repairs)
    return { ok: true, value, repairs }
  } catch (err) {
    return { ok: false, value: null, repairs: [`gate threw: ${err.message}`] }
  }
}
