/**
 * Schema gate golden-file tests (PRD Section 08). All Codex JSON passes through
 * one validation/repair gate. We feed recorded outputs (including past
 * malformed ones) and assert the gate yields the contracted shape.
 */

import { describe, it, expect } from "vitest"
import { readFileSync, readdirSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { gate } from "../server/lib/schema-gate.mjs"

const here = dirname(fileURLToPath(import.meta.url))
const goldenDir = join(here, "golden")

describe("schema gate golden files", () => {
  const files = readdirSync(goldenDir).filter((f) => f.endsWith(".json"))
  for (const file of files) {
    it(`repairs ${file} to its expected shape`, () => {
      const { jobType, input, expected } = JSON.parse(readFileSync(join(goldenDir, file), "utf8"))
      const out = gate(jobType, input)
      expect(out.ok).toBe(true)
      expect(out.value).toEqual(expected)
    })
  }
})

describe("schema gate behavior", () => {
  it("coerces a string minutes to a clamped number", () => {
    const out = gate("parse", { tasks: [{ title: "X", kind: "deep", energy: "high", minutes: "999999", due: null }] })
    expect(out.value.tasks[0].minutes).toBe(600)
    expect(out.repairs).toContain("task.minutes coerced")
  })

  it("drops tasks with no title", () => {
    const out = gate("parse", { tasks: [{ title: "" }, { title: "Keep" }] })
    expect(out.value.tasks).toHaveLength(1)
  })

  it("repairs a non-array tasks field", () => {
    const out = gate("parse", { tasks: null })
    expect(out.value.tasks).toEqual([])
    expect(out.repairs.length).toBeGreaterThan(0)
  })

  it("rejects an unknown job type", () => {
    const out = gate("nonsense", {})
    expect(out.ok).toBe(false)
  })

  it("repairs chat intents, dropping malformed ones", () => {
    const out = gate("chat", { text: "ok", intents: [{ tool: "create_task", args: {} }, { notATool: 1 }] })
    expect(out.value.intents).toHaveLength(1)
  })
})
