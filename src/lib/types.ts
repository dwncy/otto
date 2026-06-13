export type TaskKind = "deep" | "quick" | "admin" | "errand" | "someday"

export type Energy = "low" | "medium" | "high"

export type TaskStatus = "inbox" | "today" | "later" | "done"

export interface Task {
  id: string
  title: string
  kind: TaskKind
  energy: Energy
  minutes: number
  /** YYYY-MM-DD */
  due?: string
  status: TaskStatus
  createdAt: number
  completedAt?: number
  actualMinutes?: number
  snoozeCount?: number
}

export interface ParsedTask {
  title: string
  kind: TaskKind
  energy: Energy
  minutes: number
  due?: string
}

export interface Recommendation {
  task: Task
  reasons: string[]
  pitch: string
}

/* ---------------------------- v2 entities --------------------------- */

export type JobStatus =
  | "queued"
  | "running"
  | "delivered"
  | "approved"
  | "binned"
  | "failed"

export interface Job {
  id: string
  type: string
  status: JobStatus
  input: Record<string, unknown>
  result: unknown
  error: string | null
  createdAt: number
  updatedAt: number
}

export type DelegationType =
  | "draft"
  | "research"
  | "outline"
  | "decompose"
  | "brief"

export interface Artifact {
  id: string
  jobId: string | null
  type: string
  title: string
  marginNote: string
  status: "delivered" | "approved" | "binned" | "failed"
  createdAt: number
  content?: string
}

export interface PlanBlock {
  start: string
  end: string
  title: string
  taskId: string | null
  kind: string
  why: string
}

export interface Plan {
  date: string
  blocks: PlanBlock[]
  intro: string
  createdAt: number
  updatedAt: number
}

export interface DossierEntry {
  id: string
  observation: string
  kind: "energy" | "estimate" | "recurrence" | "flake" | "note"
  status: "proposed" | "confirmed" | "dismissed"
  provenance: string | null
  createdAt: number
}

export interface CalendarEvent {
  id: string
  title: string
  start: number
  end: number
  date: string
}

export interface ChatMessage {
  id: string
  role: "user" | "otto"
  text: string
  actions: { tool: string; ok: boolean; error?: string }[]
}

export const KIND_LABEL: Record<TaskKind, string> = {
  deep: "Deep work",
  quick: "Quick win",
  admin: "Admin",
  errand: "Errand",
  someday: "Someday",
}

export const ENERGY_LABEL: Record<Energy, string> = {
  low: "Low",
  medium: "Steady",
  high: "High",
}

export const DELEGATION_LABEL: Record<DelegationType, string> = {
  draft: "Draft a message",
  research: "Research & summarize",
  outline: "Outline a document",
  decompose: "Decompose a project",
  brief: "Prepare a meeting brief",
}
