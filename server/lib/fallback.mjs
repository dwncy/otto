/**
 * The fallback engine — a server-side port of v1's local heuristics (src/lib/otto.ts).
 *
 * Per the PRD (Section 06, "Graceful degradation persists"): the v1 local
 * heuristics remain the fallback engine for parse/pick when the Codex runtime
 * is unavailable. These are pure functions with no Codex dependency, so the
 * instant paths stay instant and the fake runner can lean on them in tests and
 * in this sandbox (where Codex CLI auth is absent).
 */

const KIND_SIGNALS = {
  quick:
    /\b(call|text|email|send|reply|respond|answer|confirm|ping|dm|message|follow.?up|ask|remind|cancel|reschedule|rsvp|book)\b/i,
  admin:
    /\b(invoice|pay|payment|tax(es)?|expense|receipt|renew|file|submit|form|register|bank|insurance|upload|backup|migrate|update|contract|sign|paperwork|timesheet|report)\b/i,
  errand:
    /\b(buy|pick\s?up|grocer|drop\s?off|return|post office|pharmacy|mail|print|ship|laundry|haircut|errand)\b/i,
  deep: /\b(write|draft|design|build|code|develop|plan|research|prepare|outline|edit|record|create|brainstorm|strategy|proposal|deck|pitch|study|learn|refactor|review)\b/i,
}

const SOMEDAY_SIGNAL =
  /\b(someday|maybe|eventually|one day|idea|would be (cool|nice)|at some point)\b/i
const URGENT_SIGNAL = /\b(urgent|asap|overdue|now|immediately)\b|!{2,}/i
const QUICK_MODIFIER = /\b(quick(ly)?|small|tiny|just|simply)\b/i

const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
]

export function toDateKey(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

export function dateKeyOffset(days, from = new Date()) {
  const d = new Date(from)
  d.setDate(d.getDate() + days)
  return toDateKey(d)
}

function detectDue(line, now = new Date()) {
  const lower = line.toLowerCase()
  if (URGENT_SIGNAL.test(lower)) return toDateKey(now)
  if (/\b(today|tonight|this morning|this afternoon|eod)\b/.test(lower))
    return toDateKey(now)
  if (/\btomorrow\b/.test(lower)) return dateKeyOffset(1, now)
  if (/\bnext week\b/.test(lower)) return dateKeyOffset(7, now)

  for (let i = 0; i < WEEKDAYS.length; i++) {
    const re = new RegExp(`\\b(by|on|before|this)?\\s*${WEEKDAYS[i]}\\b`)
    if (re.test(lower)) {
      let diff = (i - now.getDay() + 7) % 7
      if (diff === 0) diff = 7
      return dateKeyOffset(diff, now)
    }
  }
  return undefined
}

function detectKind(line) {
  if (SOMEDAY_SIGNAL.test(line)) return "someday"
  if (KIND_SIGNALS.errand.test(line)) return "errand"
  if (KIND_SIGNALS.admin.test(line)) return "admin"
  if (KIND_SIGNALS.quick.test(line)) return "quick"
  if (KIND_SIGNALS.deep.test(line)) return "deep"
  return line.trim().split(/\s+/).length <= 5 ? "quick" : "deep"
}

const KIND_DEFAULTS = {
  deep: { energy: "high", minutes: 90 },
  quick: { energy: "low", minutes: 10 },
  admin: { energy: "medium", minutes: 25 },
  errand: { energy: "low", minutes: 30 },
  someday: { energy: "medium", minutes: 45 },
}

function cleanTitle(line) {
  let t = line
    .replace(/^[\s\-–•*>]+/, "")
    .replace(/^(todo|task)[:\s]+/i, "")
    .replace(/^(someday|maybe|idea)[:\s]+/i, "")
    .replace(/!{2,}/g, "")
    .trim()
  if (t.length > 0) t = t[0].toUpperCase() + t.slice(1)
  return t.replace(/[.\s]+$/, "")
}

export function parseBrainDump(text, now = new Date()) {
  const lines = text
    .split(/\n|;/)
    .map((l) => l.trim())
    .filter((l) => l.length > 2)

  return lines.map((line) => {
    const kind = detectKind(line)
    const defaults = KIND_DEFAULTS[kind]
    let minutes = defaults.minutes

    const explicit = line.match(/\b(\d{1,3})\s?(min(ute)?s?|m)\b/i)
    if (explicit) minutes = Math.min(240, parseInt(explicit[1], 10))
    else if (QUICK_MODIFIER.test(line)) minutes = Math.min(minutes, 15)

    return {
      title: cleanTitle(line),
      kind,
      energy: defaults.energy,
      minutes,
      due: kind === "someday" ? null : (detectDue(line, now) ?? null),
    }
  })
}

const ENERGY_RANK = { low: 0, medium: 1, high: 2 }

/** Pure pick: returns { taskId, pitch, reasons } shaped like the Codex output. */
export function pickNextAction(tasks, userEnergy, now = new Date()) {
  const candidates = tasks.filter(
    (t) => t.status === "today" || t.status === "inbox"
  )
  if (candidates.length === 0)
    return { taskId: null, pitch: "", reasons: [] }

  const todayKey = toDateKey(now)
  let best = null

  for (const task of candidates) {
    let score = 0
    const reasons = []

    if (task.due && task.due < todayKey) {
      score += 100
      reasons.push("it's overdue, and overdue things get louder, not easier")
    } else if (task.due === todayKey) {
      score += 60
      reasons.push("it's due today")
    }

    const gap = ENERGY_RANK[task.energy] - ENERGY_RANK[userEnergy]
    if (gap === 0) {
      score += 30
      reasons.push("it matches your current energy exactly")
    } else if (gap < 0) {
      score += 12
      reasons.push("it asks less of you than you have to give")
    } else {
      score -= 35 * gap
    }

    if (userEnergy === "low" && task.minutes <= 15) {
      score += 18
      reasons.push("a fast win will buy momentum for the rest")
    }
    if (userEnergy === "high" && task.kind === "deep") {
      score += 22
      reasons.push("high energy is too expensive to spend on busywork")
    }

    if (task.status === "today") score += 10

    const ageDays = (now.getTime() - task.createdAt) / 86_400_000
    score += Math.min(8, ageDays * 2)

    if (!best || score > best.score) best = { task, score, reasons }
  }

  if (!best) return { taskId: null, pitch: "", reasons: [] }

  const t = best.task
  const mins =
    t.minutes >= 60
      ? `about ${Math.round(t.minutes / 30) / 2} hours`
      : `about ${t.minutes} minutes`
  const pitch =
    best.reasons.length > 0
      ? `I'd start here because ${best.reasons[0]}. It should take ${mins}. Everything else can wait its turn.`
      : `Nothing is on fire, so let's pick deliberately. This one takes ${mins} — start it before the day decides for you.`

  return { taskId: t.id, pitch, reasons: best.reasons }
}

const SHRINK = {
  deep: [
    "Open the file. Write one deliberately terrible sentence. You're allowed to fix it later — that's the whole trick.",
    "Don't do the task. Just write three bullet points describing what 'done' looks like. That's it.",
  ],
  quick: [
    "Draft it in one blunt sentence. Politeness pass afterwards. Send within two minutes of writing it.",
  ],
  admin: [
    "Don't do the paperwork. Just find the document or link you need and leave it open on screen.",
  ],
  errand: [
    "Put the thing by the door, or pin the location in your maps app. The errand is now half-run.",
  ],
  someday: [
    "Write one sentence about why this idea excites you, then put it back on the shelf. It'll keep.",
  ],
}

export function shrinkTask(task) {
  const options = SHRINK[task.kind] ?? SHRINK.quick
  return options[0]
}
