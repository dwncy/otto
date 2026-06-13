/**
 * The planner (PRD F2 / Section 06 / Section 08).
 *
 * The deterministic pre-prompt assembly (candidate selection, immovable
 * blocks, context budget) and the post-validation of returned plans (no
 * overlaps, no scheduling over events) are PURE functions, tested as such.
 *
 * Times are minutes-from-midnight internally; serialized as "HH:MM".
 */

const DEFAULT_DAY_START = 9 * 60 // 09:00
const DEFAULT_DAY_END = 18 * 60 // 18:00

export function toMin(hhmm) {
  const [h, m] = String(hhmm).split(":").map(Number)
  return (h || 0) * 60 + (m || 0)
}

export function toHHMM(min) {
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`
}

/**
 * Apply the user's estimate-inflation correction from the Dossier.
 * corrections: { [kind]: factor } where factor>1 means tasks run long.
 */
export function inflate(minutes, kind, corrections = {}) {
  const f = corrections[kind] ?? 1
  return Math.max(5, Math.round(minutes * f))
}

/**
 * Assemble the deterministic inputs for a plan: pick candidate tasks, turn
 * calendar events into immovable blocks, and trim to a context budget.
 *
 * @returns {{ candidates, immovable, dayStart, dayEnd }}
 */
export function assemble({
  tasks = [],
  events = [],
  dayStart = DEFAULT_DAY_START,
  dayEnd = DEFAULT_DAY_END,
  corrections = {},
  budget = 12,
} = {}) {
  // Immovable blocks come from calendar events (already in minutes-from-midnight).
  const immovable = events
    .map((e) => ({
      start: typeof e.start === "number" ? e.start : toMin(e.start),
      end: typeof e.end === "number" ? e.end : toMin(e.end),
      title: e.title,
      kind: "event",
      taskId: null,
    }))
    .filter((b) => b.end > b.start)
    .sort((a, b) => a.start - b.start)

  // Candidate tasks: today + inbox, due/overdue first, capped to budget.
  const todayKey = new Date().toISOString().slice(0, 10)
  const candidates = tasks
    .filter((t) => t.status === "today" || t.status === "inbox")
    .map((t) => ({
      ...t,
      planMinutes: inflate(t.minutes, t.kind, corrections),
      urgency: t.due && t.due <= todayKey ? 2 : t.due ? 1 : 0,
    }))
    .sort((a, b) => b.urgency - a.urgency || a.createdAt - b.createdAt)
    .slice(0, budget)

  return { candidates, immovable, dayStart, dayEnd }
}

/**
 * A deterministic greedy scheduler used by the fallback engine (and as a sane
 * default the real plan can be validated against). Fills free gaps between
 * immovable event blocks with candidate tasks, highest urgency first.
 */
export function schedule({ candidates, immovable, dayStart, dayEnd }) {
  const blocks = [...immovable]
  // Build free gaps around immovable blocks.
  let cursor = dayStart
  const queue = [...candidates]
  const placed = []

  const sortedImmovable = [...immovable].sort((a, b) => a.start - b.start)
  const gaps = []
  for (const ev of sortedImmovable) {
    if (ev.start > cursor) gaps.push([cursor, Math.min(ev.start, dayEnd)])
    cursor = Math.max(cursor, ev.end)
  }
  if (cursor < dayEnd) gaps.push([cursor, dayEnd])

  for (const [gStart, gEnd] of gaps) {
    let t = gStart
    while (t < gEnd && queue.length) {
      const task = queue[0]
      const dur = Math.min(task.planMinutes, gEnd - t)
      if (dur < 5) break
      placed.push({
        start: toHHMM(t),
        end: toHHMM(t + dur),
        title: task.title,
        taskId: task.id,
        kind: task.kind,
        why: blockReason(task),
      })
      queue.shift()
      t += dur + 5 // small buffer between blocks
    }
  }

  const eventBlocks = sortedImmovable.map((e) => ({
    start: toHHMM(e.start),
    end: toHHMM(e.end),
    title: e.title,
    taskId: null,
    kind: "event",
    why: "Fixed on your calendar.",
  }))

  return [...eventBlocks, ...placed].sort((a, b) => toMin(a.start) - toMin(b.start))
}

function blockReason(task) {
  if (task.urgency === 2) return "Due today — it gets louder, not easier."
  if (task.kind === "deep") return "Deep work, placed while you're sharp."
  if (task.kind === "quick") return "A quick win to keep momentum."
  return "Slotted where it fits without crowding the fixed points."
}

/**
 * Post-validation (PRD Section 08): a returned plan must have no overlaps and
 * must not schedule a task over a calendar event. Returns issues; empty = valid.
 */
export function validatePlan(blocks, events = []) {
  const issues = []
  const sorted = [...blocks].sort((a, b) => toMin(a.start) - toMin(b.start))

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]
    const cur = sorted[i]
    if (toMin(cur.start) < toMin(prev.end)) {
      issues.push(`overlap: "${prev.title}" and "${cur.title}"`)
    }
    if (toMin(cur.end) <= toMin(cur.start)) {
      issues.push(`non-positive duration: "${cur.title}"`)
    }
  }

  const evRanges = events.map((e) => ({
    start: typeof e.start === "number" ? e.start : toMin(e.start),
    end: typeof e.end === "number" ? e.end : toMin(e.end),
    title: e.title,
  }))
  for (const b of sorted) {
    if (b.kind === "event") continue
    for (const ev of evRanges) {
      const bs = toMin(b.start)
      const be = toMin(b.end)
      if (bs < ev.end && be > ev.start) {
        issues.push(`"${b.title}" scheduled over event "${ev.title}"`)
      }
    }
  }
  return issues
}

/**
 * Build a complete fallback plan (used by the fake runner / when Codex is
 * unreachable). Pure, deterministic, and post-validated.
 */
export function buildFallbackPlan(input) {
  const assembled = assemble(input)
  const blocks = schedule(assembled)
  const issues = validatePlan(blocks, input.events ?? [])
  return {
    intro:
      "Here's the shape of the day. I've worked around what's fixed on your calendar and put the heavy lifting where you're sharpest. It's a plan, not a sentence — move what you must.",
    blocks,
    issues,
  }
}

/**
 * Replan from now ("the day got away from me"): drop past blocks, keep future
 * events, reschedule remaining tasks starting at `nowMin`.
 */
export function replanFromNow({ blocks = [], events = [], nowMin, dayEnd = DEFAULT_DAY_END, corrections = {} }) {
  const remainingTasks = blocks
    .filter((b) => b.kind !== "event" && toMin(b.end) > nowMin && b.taskId)
    .map((b) => ({
      id: b.taskId,
      title: b.title,
      kind: b.kind,
      minutes: toMin(b.end) - toMin(b.start),
      status: "today",
      createdAt: 0,
    }))
  const futureEvents = events.filter(
    (e) => (typeof e.end === "number" ? e.end : toMin(e.end)) > nowMin
  )
  return buildFallbackPlan({
    tasks: remainingTasks,
    events: futureEvents,
    dayStart: nowMin,
    dayEnd,
    corrections,
  })
}
