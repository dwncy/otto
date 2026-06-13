/**
 * Dossier math (PRD Section 08): estimate-inflation and recurrence detection
 * as pure statistics. Property-style unit tests.
 */

import { describe, it, expect } from "vitest"
import {
  estimateInflation,
  detectRecurring,
  detectFlakes,
  energyCurve,
  median,
  normalizeTitle,
  buildContextBlock,
} from "../server/lib/dossier-math.mjs"

describe("estimateInflation", () => {
  it("returns the median ratio per kind", () => {
    const records = [
      { kind: "deep", estMinutes: 60, actualMinutes: 90 },
      { kind: "deep", estMinutes: 30, actualMinutes: 60 },
      { kind: "deep", estMinutes: 60, actualMinutes: 120 },
      { kind: "quick", estMinutes: 10, actualMinutes: 10 },
    ]
    const f = estimateInflation(records)
    expect(f.deep).toBe(2) // median of [1.5, 2, 2]
    expect(f.quick).toBe(1)
  })

  it("property: factor is always within [0.25, 4]", () => {
    for (let trial = 0; trial < 200; trial++) {
      const records = Array.from({ length: 1 + (trial % 7) }, () => ({
        kind: "x",
        estMinutes: 1 + Math.random() * 120,
        actualMinutes: 1 + Math.random() * 600,
      }))
      const f = estimateInflation(records)
      if (f.x !== undefined) {
        expect(f.x).toBeGreaterThanOrEqual(0.25)
        expect(f.x).toBeLessThanOrEqual(4)
      }
    }
  })

  it("ignores records with non-positive estimates or actuals", () => {
    const f = estimateInflation([
      { kind: "deep", estMinutes: 0, actualMinutes: 50 },
      { kind: "deep", estMinutes: 60, actualMinutes: -1 },
    ])
    expect(f.deep).toBeUndefined()
  })
})

describe("median", () => {
  it("handles even and odd lengths", () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 2, 3])).toBe(2.5)
    expect(median([])).toBe(1)
  })
})

describe("detectRecurring", () => {
  it("detects a roughly-monthly chore", () => {
    const base = Date.UTC(2026, 0, 1)
    const month = 30 * 86_400_000
    const completions = [0, 1, 2, 3].map((i) => ({
      title: "Pay the rent",
      completedAt: base + i * month,
    }))
    const out = detectRecurring(completions)
    expect(out).toHaveLength(1)
    expect(out[0].intervalDays).toBeGreaterThanOrEqual(29)
    expect(out[0].intervalDays).toBeLessThanOrEqual(31)
  })

  it("ignores irregular completions (high variance)", () => {
    const base = Date.UTC(2026, 0, 1)
    const day = 86_400_000
    const completions = [0, 1, 40, 41].map((i) => ({ title: "Random task", completedAt: base + i * day }))
    expect(detectRecurring(completions)).toHaveLength(0)
  })

  it("requires a minimum count", () => {
    const completions = [0, 30].map((i) => ({ title: "Twice", completedAt: i * 86_400_000 }))
    expect(detectRecurring(completions)).toHaveLength(0)
  })

  it("property: every detected interval is positive", () => {
    for (let trial = 0; trial < 100; trial++) {
      const n = 3 + (trial % 5)
      const step = 1 + Math.floor(Math.random() * 40)
      const completions = Array.from({ length: n }, (_, i) => ({
        title: "Chore",
        completedAt: i * step * 86_400_000,
      }))
      for (const r of detectRecurring(completions)) {
        expect(r.intervalDays).toBeGreaterThan(0)
      }
    }
  })
})

describe("normalizeTitle", () => {
  it("strips filler and punctuation", () => {
    expect(normalizeTitle("Pay the Rent!")).toBe("pay rent")
    expect(normalizeTitle("Email my accountant")).toBe("email accountant")
  })
})

describe("detectFlakes", () => {
  it("surfaces tasks snoozed past the threshold", () => {
    const out = detectFlakes([
      { title: "Invoice", snoozeCount: 4 },
      { title: "Quick reply", snoozeCount: 1 },
    ])
    expect(out).toHaveLength(1)
    expect(out[0].title).toBe("Invoice")
  })
})

describe("energyCurve", () => {
  it("buckets completions by time of day", () => {
    const curve = energyCurve([
      { completedHour: 9 }, { completedHour: 10 }, { completedHour: 14 }, { completedHour: 20 },
    ])
    expect(curve).toEqual({ morning: 2, afternoon: 1, evening: 1 })
  })
})

describe("buildContextBlock", () => {
  it("caps and ranks entries", () => {
    const entries = Array.from({ length: 60 }, (_, i) => ({
      observation: `obs ${i}`,
      weight: i,
      confirmedAt: Date.now(),
    }))
    const block = buildContextBlock(entries, { cap: 40 })
    expect(block.split("\n")).toHaveLength(40)
    // Highest weight should be present, lowest dropped.
    expect(block).toContain("obs 59")
    expect(block).not.toContain("obs 0\n")
  })
})
