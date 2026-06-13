/**
 * Dossier math (PRD F3 / Section 08): estimate-inflation correction and
 * recurring-task detection as PURE statistics. Property-style unit-tested.
 *
 * No Codex, no DB — just functions over arrays of completion records.
 */

/**
 * Estimate-inflation factor per task kind.
 * record: { kind, estMinutes, actualMinutes }
 * Returns { [kind]: factor } where factor = median(actual/est), clamped sane.
 */
export function estimateInflation(records = []) {
  const byKind = new Map()
  for (const r of records) {
    if (!r || !r.kind) continue
    const est = Number(r.estMinutes)
    const act = Number(r.actualMinutes)
    if (!(est > 0) || !(act > 0)) continue
    if (!byKind.has(r.kind)) byKind.set(r.kind, [])
    byKind.get(r.kind).push(act / est)
  }
  const out = {}
  for (const [kind, ratios] of byKind) {
    out[kind] = clamp(median(ratios), 0.25, 4)
  }
  return out
}

export function median(nums) {
  if (nums.length === 0) return 1
  const s = [...nums].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

function clamp(x, lo, hi) {
  return Math.max(lo, Math.min(hi, x))
}

/**
 * Energy curve: completion rate by hour-of-day bucket (morning/afternoon/evening).
 * records: { completedHour, kind }
 */
export function energyCurve(records = []) {
  const buckets = { morning: 0, afternoon: 0, evening: 0 }
  for (const r of records) {
    const h = Number(r.completedHour)
    if (!Number.isFinite(h)) continue
    if (h < 12) buckets.morning++
    else if (h < 17) buckets.afternoon++
    else buckets.evening++
  }
  return buckets
}

/**
 * Recurrence detection: given completion timestamps (ms) for tasks with the
 * same normalized title, detect a roughly-regular interval.
 *
 * @returns {Array<{ title, intervalDays, count }>} for titles recurring >= minCount
 *          with a low coefficient of variation.
 */
export function detectRecurring(completions = [], { minCount = 3, maxCv = 0.5 } = {}) {
  const byTitle = new Map()
  for (const c of completions) {
    if (!c || !c.title || !Number.isFinite(Number(c.completedAt))) continue
    const key = normalizeTitle(c.title)
    if (!byTitle.has(key)) byTitle.set(key, { title: c.title, times: [] })
    byTitle.get(key).times.push(Number(c.completedAt))
  }

  const results = []
  for (const { title, times } of byTitle.values()) {
    if (times.length < minCount) continue
    times.sort((a, b) => a - b)
    const gaps = []
    for (let i = 1; i < times.length; i++) {
      gaps.push((times[i] - times[i - 1]) / 86_400_000)
    }
    const m = mean(gaps)
    if (m <= 0) continue
    const cv = stddev(gaps) / m
    if (cv <= maxCv) {
      results.push({ title, intervalDays: Math.round(m), count: times.length })
    }
  }
  return results
}

export function normalizeTitle(title) {
  return String(title)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\b(the|a|an|for|to|my|this|next|last)\b/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

function mean(nums) {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0
}

function stddev(nums) {
  if (nums.length < 2) return 0
  const m = mean(nums)
  return Math.sqrt(mean(nums.map((x) => (x - m) ** 2)))
}

/**
 * Flake detection: tasks snoozed/skipped many times.
 * records: { title, snoozeCount }
 */
export function detectFlakes(records = [], threshold = 3) {
  return records
    .filter((r) => Number(r.snoozeCount) >= threshold)
    .map((r) => ({ title: r.title, snoozeCount: Number(r.snoozeCount) }))
}

/**
 * Serialize confirmed dossier entries into a capped context block for prompts
 * (PRD: ~40 entries, recency- and relevance-weighted, with provenance).
 */
export function buildContextBlock(entries = [], { cap = 40 } = {}) {
  const ranked = [...entries]
    .map((e) => ({
      ...e,
      score: (Number(e.weight) || 1) * recencyBoost(e.confirmedAt ?? e.createdAt),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, cap)
  return ranked.map((e) => `- ${e.observation}`).join("\n")
}

function recencyBoost(ts) {
  if (!Number.isFinite(Number(ts))) return 1
  const ageDays = (Date.now() - Number(ts)) / 86_400_000
  return 1 / (1 + ageDays / 30) // halves roughly every month
}
