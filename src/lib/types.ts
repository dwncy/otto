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
