import type {
  Energy,
  ParsedTask,
  Recommendation,
  Task,
  TaskKind,
} from "./types"

/* ------------------------------------------------------------------ */
/* Otto is a simulated chief of staff. Every "AI" decision in the app  */
/* runs through this file, so swapping in a real LLM later means       */
/* replacing these functions with API calls and keeping the contract. */
/* ------------------------------------------------------------------ */

const KIND_SIGNALS: Record<Exclude<TaskKind, "someday">, RegExp> = {
  quick:
    /\b(call|text|email|send|reply|respond|answer|confirm|ping|dm|message|follow.?up|ask|remind|cancel|reschedule|rsvp|book)\b/i,
  admin:
    /\b(invoice|pay|payment|tax(es)?|expense|receipt|renew|file|submit|form|register|bank|insurance|upload|backup|migrate|update|contract|sign|paperwork|timesheet|report)\b/i,
  errand:
    /\b(buy|pick\s?up|grocer|drop\s?off|return|post office|pharmacy|mail|print|ship|laundry|haircut|errand)\b/i,
  deep: /\b(write|draft|design|build|code|develop|plan|research|prepare|outline|edit|record|create|brainstorm|strategy|proposal|deck|pitch|study|learn|refactor|review)\b/i,
}

const SOMEDAY_SIGNAL = /\b(someday|maybe|eventually|one day|idea|would be (cool|nice)|at some point)\b/i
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

export function toDateKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

export function dateKeyOffset(days: number, from = new Date()): string {
  const d = new Date(from)
  d.setDate(d.getDate() + days)
  return toDateKey(d)
}

function detectDue(line: string, now = new Date()): string | undefined {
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

function detectKind(line: string): TaskKind {
  if (SOMEDAY_SIGNAL.test(line)) return "someday"
  // Order matters: errands and admin are more specific than "deep" verbs.
  if (KIND_SIGNALS.errand.test(line)) return "errand"
  if (KIND_SIGNALS.admin.test(line)) return "admin"
  if (KIND_SIGNALS.quick.test(line)) return "quick"
  if (KIND_SIGNALS.deep.test(line)) return "deep"
  return line.trim().split(/\s+/).length <= 5 ? "quick" : "deep"
}

const KIND_DEFAULTS: Record<TaskKind, { energy: Energy; minutes: number }> = {
  deep: { energy: "high", minutes: 90 },
  quick: { energy: "low", minutes: 10 },
  admin: { energy: "medium", minutes: 25 },
  errand: { energy: "low", minutes: 30 },
  someday: { energy: "medium", minutes: 45 },
}

function cleanTitle(line: string): string {
  let t = line
    .replace(/^[\s\-–•*>]+/, "")
    .replace(/^(todo|task)[:\s]+/i, "")
    .replace(/^(someday|maybe|idea)[:\s]+/i, "")
    .replace(/!{2,}/g, "")
    .trim()
  if (t.length > 0) t = t[0].toUpperCase() + t.slice(1)
  return t.replace(/[.\s]+$/, "")
}

export function parseBrainDump(text: string, now = new Date()): ParsedTask[] {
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
      due: kind === "someday" ? undefined : detectDue(line, now),
    }
  })
}

/* ----------------------------- decider ---------------------------- */

const ENERGY_RANK: Record<Energy, number> = { low: 0, medium: 1, high: 2 }

export function pickNextAction(
  tasks: Task[],
  userEnergy: Energy,
  now = new Date()
): Recommendation | null {
  const candidates = tasks.filter(
    (t) => t.status === "today" || t.status === "inbox"
  )
  if (candidates.length === 0) return null

  const todayKey = toDateKey(now)
  let best: { task: Task; score: number; reasons: string[] } | null = null

  for (const task of candidates) {
    let score = 0
    const reasons: string[] = []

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

  if (!best) return null

  const t = best.task
  const mins =
    t.minutes >= 60
      ? `about ${Math.round(t.minutes / 30) / 2} hours`
      : `about ${t.minutes} minutes`
  const pitch =
    best.reasons.length > 0
      ? `I'd start here because ${best.reasons[0]}. It should take ${mins}. Everything else can wait its turn.`
      : `Nothing is on fire, so let's pick deliberately. This one takes ${mins} — start it before the day decides for you.`

  return { task: t, reasons: best.reasons, pitch }
}

/* --------------------------- the shrinker ------------------------- */

const SHRINK: Record<TaskKind, string[]> = {
  deep: [
    "Open the file. Write one deliberately terrible sentence. You're allowed to fix it later — that's the whole trick.",
    "Don't do the task. Just write three bullet points describing what 'done' looks like. That's it.",
    "Set a 10-minute timer and only collect raw material — links, notes, fragments. No producing allowed yet.",
  ],
  quick: [
    "Draft it in one blunt sentence. Politeness pass afterwards. Send within two minutes of writing it.",
    "Open the thread, type 'Quick answer:' and finish that sentence. Done counts more than eloquent.",
  ],
  admin: [
    "Don't do the paperwork. Just find the document or link you need and leave it open on screen. That's today's version of this task.",
    "Fill in only the fields you know off the top of your head. Blanks are a future problem.",
  ],
  errand: [
    "Put the thing by the door, or pin the location in your maps app. The errand is now half-run.",
    "Bundle it: what else is within 500 meters of that place? Two birds, one trip.",
  ],
  someday: [
    "Write one sentence about why this idea excites you, then put it back on the shelf. It'll keep.",
  ],
}

export function shrinkTask(task: Task): string {
  const options = SHRINK[task.kind]
  return options[Math.floor(Math.random() * options.length)]
}

/* ----------------------------- the voice -------------------------- */

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

export function greeting(now = new Date()): string {
  const h = now.getHours()
  if (h < 5)
    return pick([
      "It is deeply, impressively late. I'll keep the briefing short if you keep the promises small.",
      "The night shift, I see. Very well — one task, then bed. I'm watching.",
    ])
  if (h < 12)
    return pick([
      "Good morning. I've read the room, sorted the noise, and kept only what matters.",
      "Morning. The day hasn't made any demands yet — let's choose before it does.",
      "Good morning. Coffee first, then one decisive act. I have a candidate.",
    ])
  if (h < 17)
    return pick([
      "Good afternoon. The morning is a sunk cost — the afternoon is wide open.",
      "Afternoon. Whatever happened before noon, we work with what's in front of us.",
    ])
  return pick([
    "Good evening. Days are judged by what got finished, not what got started. Let's finish one thing.",
    "Evening. A small, honest win before close of business would look excellent in the ledger.",
  ])
}

export const THINKING_LINES = [
  "Consulting the ledger…",
  "Weighing your options…",
  "Reading between the lines…",
  "Sorting signal from noise…",
  "Doing the executive functioning…",
]

export const CELEBRATIONS = [
  "Done, noted, and filed. You're dangerous today.",
  "Excellent. I've recorded it in the ledger with a small flourish.",
  "One down. Momentum is a flywheel and you just pushed it.",
  "Splendid. Future-you sends their regards.",
  "Filed under 'handled'. Shall we keep going while it's working?",
]

export const TRIAGE_LINES = [
  "Inbox parsed. I've taken my best guess at what each item costs you — correct me freely.",
  "Sorted. I read your scrawl so you don't have to.",
  "All structured. Untangling thoughts is most of my job description.",
]

export function emptyTodayLine(): string {
  return pick([
    "The slate is clean. Either you're a machine, or it's time to pull something from the inbox.",
    "Nothing scheduled. This is either zen or denial — capture something and I'll tell you which.",
  ])
}

export function reviewObservation(tasks: Task[], now = new Date()): string[] {
  const weekAgo = now.getTime() - 7 * 86_400_000
  const done = tasks.filter(
    (t) => t.status === "done" && (t.completedAt ?? 0) >= weekAgo
  )
  const obs: string[] = []

  if (done.length === 0) {
    obs.push(
      "A quiet week in the ledger. No judgment — but let's get one small thing finished today so next week's page isn't blank."
    )
    return obs
  }

  const minutes = done.reduce((s, t) => s + t.minutes, 0)
  obs.push(
    `You finished ${done.length} ${done.length === 1 ? "task" : "tasks"} this week — roughly ${
      minutes >= 60 ? `${Math.round(minutes / 6) / 10} hours` : `${minutes} minutes`
    } of reclaimed attention.`
  )

  const byDay = new Map<number, number>()
  for (const t of done) {
    const d = new Date(t.completedAt!)
    byDay.set(d.getDay(), (byDay.get(d.getDay()) ?? 0) + 1)
  }
  const bestDay = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0]
  if (bestDay && done.length >= 3) {
    obs.push(
      `${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][bestDay[0]]} was your power day. Worth protecting it.`
    )
  }

  const deepCount = done.filter((t) => t.kind === "deep").length
  if (deepCount === 0) {
    obs.push(
      "All maintenance, no deep work this week. The important-but-not-urgent things are getting lonely."
    )
  } else {
    obs.push(
      `${deepCount} deep work ${deepCount === 1 ? "session" : "sessions"} completed. That's the needle-moving kind.`
    )
  }

  return obs
}

export function computeStreak(tasks: Task[], now = new Date()): number {
  const doneDays = new Set(
    tasks
      .filter((t) => t.status === "done" && t.completedAt)
      .map((t) => toDateKey(new Date(t.completedAt!)))
  )
  let streak = 0
  // Today counts if something is done; otherwise the streak survives until tomorrow.
  let cursor = doneDays.has(toDateKey(now)) ? 0 : 1
  for (;;) {
    const key = dateKeyOffset(-cursor, now)
    if (doneDays.has(key)) {
      streak++
      cursor++
    } else break
  }
  return streak
}

/** Fake latency so Otto's "thinking" reads as deliberate, not instant. */
export function deliberate<T>(value: T, ms = 700 + Math.random() * 500): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms))
}
