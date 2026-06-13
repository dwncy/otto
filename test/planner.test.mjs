/**
 * Planner assembly + post-validation (PRD Section 08). Pure functions.
 */

import { describe, it, expect } from "vitest"
import {
  assemble,
  schedule,
  validatePlan,
  buildFallbackPlan,
  replanFromNow,
  inflate,
  toMin,
  toHHMM,
} from "../server/lib/planner.mjs"

const task = (over = {}) => ({
  id: over.id ?? Math.random().toString(36).slice(2, 7),
  title: over.title ?? "A task",
  kind: over.kind ?? "quick",
  energy: "medium",
  minutes: over.minutes ?? 30,
  status: over.status ?? "today",
  due: over.due,
  createdAt: over.createdAt ?? 0,
})

describe("time helpers", () => {
  it("round-trips HH:MM", () => {
    expect(toHHMM(toMin("09:30"))).toBe("09:30")
    expect(toMin("13:45")).toBe(13 * 60 + 45)
  })
})

describe("estimate inflation", () => {
  it("applies a per-kind factor", () => {
    expect(inflate(60, "deep", { deep: 1.5 })).toBe(90)
    expect(inflate(60, "quick", {})).toBe(60)
  })
})

describe("assemble", () => {
  it("selects today+inbox candidates, due-first, within budget", () => {
    const tasks = [
      task({ id: "a", status: "later" }),
      task({ id: "b", status: "today", due: "2000-01-01" }), // overdue
      task({ id: "c", status: "inbox" }),
    ]
    const { candidates, immovable } = assemble({ tasks, events: [], budget: 5 })
    const ids = candidates.map((c) => c.id)
    expect(ids).not.toContain("a") // 'later' excluded
    expect(ids[0]).toBe("b") // urgency first
    expect(immovable).toEqual([])
  })

  it("turns events into sorted immovable blocks", () => {
    const events = [
      { title: "Call", start: 14 * 60, end: 15 * 60 },
      { title: "Standup", start: 9 * 60, end: 9 * 60 + 30 },
    ]
    const { immovable } = assemble({ tasks: [], events })
    expect(immovable.map((b) => b.title)).toEqual(["Standup", "Call"])
  })

  it("honors the context budget", () => {
    const tasks = Array.from({ length: 30 }, (_, i) => task({ id: `t${i}` }))
    const { candidates } = assemble({ tasks, events: [], budget: 8 })
    expect(candidates).toHaveLength(8)
  })
})

describe("schedule + validate", () => {
  it("produces a plan with no overlaps and no scheduling over events", () => {
    const tasks = [
      task({ id: "a", minutes: 60, kind: "deep" }),
      task({ id: "b", minutes: 30, kind: "quick" }),
      task({ id: "c", minutes: 45, kind: "admin" }),
    ]
    const events = [{ title: "Client call", start: 14 * 60, end: 15 * 60 }]
    const assembled = assemble({ tasks, events, dayStart: 9 * 60, dayEnd: 18 * 60 })
    const blocks = schedule(assembled)
    expect(validatePlan(blocks, events)).toEqual([])
    // The event must appear as an immovable block.
    expect(blocks.some((b) => b.kind === "event" && b.title === "Client call")).toBe(true)
  })

  it("validatePlan flags an overlap", () => {
    const blocks = [
      { start: "09:00", end: "10:00", title: "A", kind: "deep" },
      { start: "09:30", end: "10:30", title: "B", kind: "quick" },
    ]
    expect(validatePlan(blocks, [])).toHaveLength(1)
  })

  it("validatePlan flags a task scheduled over an event", () => {
    const blocks = [{ start: "14:15", end: "14:45", title: "Sneaky", kind: "quick" }]
    const events = [{ title: "Call", start: 14 * 60, end: 15 * 60 }]
    expect(validatePlan(blocks, events)[0]).toMatch(/over event/)
  })
})

describe("buildFallbackPlan", () => {
  it("is deterministic and self-consistent", () => {
    const input = {
      tasks: [task({ id: "a", minutes: 60, kind: "deep" }), task({ id: "b", minutes: 20 })],
      events: [{ title: "Lunch", start: 12 * 60, end: 13 * 60 }],
      dayStart: 9 * 60,
      dayEnd: 17 * 60,
    }
    const p1 = buildFallbackPlan(input)
    const p2 = buildFallbackPlan(input)
    expect(p1.blocks).toEqual(p2.blocks)
    expect(p1.issues).toEqual([])
    expect(p1.intro).toBeTruthy()
  })
})

describe("replanFromNow", () => {
  it("drops past blocks and reschedules remaining tasks from now", () => {
    const blocks = [
      { start: "09:00", end: "10:00", title: "Done thing", kind: "deep", taskId: "a" },
      { start: "15:00", end: "16:00", title: "Future thing", kind: "admin", taskId: "b" },
    ]
    const replanned = replanFromNow({ blocks, events: [], nowMin: 13 * 60, dayEnd: 18 * 60 })
    const titles = replanned.blocks.map((b) => b.title)
    expect(titles).toContain("Future thing")
    expect(titles).not.toContain("Done thing")
    expect(replanned.blocks.every((b) => toMin(b.start) >= 13 * 60)).toBe(true)
  })
})
