/* eslint-disable react-refresh/only-export-components */
import * as React from "react"

import { dateKeyOffset, toDateKey } from "./otto"
import type { Energy, ParsedTask, Task, TaskStatus } from "./types"

const STORAGE_KEY = "otto-state-v1"

export type View = "briefing" | "capture" | "focus" | "ledger"

interface PersistedState {
  tasks: Task[]
  energy: Energy
  energyDate: string
}

interface OttoState extends PersistedState {
  view: View
  focusTaskId: string | null
}

type Action =
  | { type: "navigate"; view: View }
  | { type: "set-energy"; energy: Energy }
  | { type: "add-tasks"; tasks: ParsedTask[]; status: TaskStatus }
  | { type: "set-status"; id: string; status: TaskStatus }
  | { type: "complete"; id: string }
  | { type: "delete"; id: string }
  | { type: "start-focus"; id: string }
  | { type: "end-focus" }

function uid() {
  return Math.random().toString(36).slice(2, 10)
}

function hoursAgo(h: number) {
  return Date.now() - h * 3_600_000
}

function seedTasks(): Task[] {
  return [
    {
      id: uid(),
      title: "Send invoice to Meridian Co for the March retainer",
      kind: "admin",
      energy: "medium",
      minutes: 20,
      due: toDateKey(new Date()),
      status: "today",
      createdAt: hoursAgo(26),
    },
    {
      id: uid(),
      title: "Reply to Sarah about the workshop date",
      kind: "quick",
      energy: "low",
      minutes: 5,
      due: toDateKey(new Date()),
      status: "today",
      createdAt: hoursAgo(20),
    },
    {
      id: uid(),
      title: "Write the first draft of the conference talk outline",
      kind: "deep",
      energy: "high",
      minutes: 90,
      status: "today",
      createdAt: hoursAgo(50),
    },
    {
      id: uid(),
      title: "Renew the business insurance policy",
      kind: "admin",
      energy: "medium",
      minutes: 25,
      due: dateKeyOffset(3),
      status: "inbox",
      createdAt: hoursAgo(4),
    },
    {
      id: uid(),
      title: "Buy an HDMI cable before Thursday's client demo",
      kind: "errand",
      energy: "low",
      minutes: 30,
      due: dateKeyOffset(2),
      status: "inbox",
      createdAt: hoursAgo(3),
    },
    {
      id: uid(),
      title: "Research pricing for the productized audit offer",
      kind: "deep",
      energy: "high",
      minutes: 60,
      status: "later",
      createdAt: hoursAgo(70),
    },
    {
      id: uid(),
      title: "Turn the newsletter archive into a podcast",
      kind: "someday",
      energy: "medium",
      minutes: 45,
      status: "later",
      createdAt: hoursAgo(120),
    },
    {
      id: uid(),
      title: "Email the accountant about Q2 estimates",
      kind: "quick",
      energy: "low",
      minutes: 10,
      status: "done",
      createdAt: hoursAgo(30),
      completedAt: hoursAgo(22),
    },
    {
      id: uid(),
      title: "Draft the case study for the Hartley project",
      kind: "deep",
      energy: "high",
      minutes: 75,
      status: "done",
      createdAt: hoursAgo(75),
      completedAt: hoursAgo(48),
    },
    {
      id: uid(),
      title: "Book the co-working space for next month",
      kind: "admin",
      energy: "medium",
      minutes: 15,
      status: "done",
      createdAt: hoursAgo(80),
      completedAt: hoursAgo(52),
    },
  ]
}

function loadPersisted(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedState
      if (Array.isArray(parsed.tasks)) {
        // An energy check-in only lasts a day.
        if (parsed.energyDate !== toDateKey(new Date())) {
          return { ...parsed, energy: "medium", energyDate: "" }
        }
        return parsed
      }
    }
  } catch {
    // fall through to seed
  }
  return { tasks: seedTasks(), energy: "medium", energyDate: "" }
}

function reducer(state: OttoState, action: Action): OttoState {
  switch (action.type) {
    case "navigate":
      return { ...state, view: action.view }
    case "set-energy":
      return {
        ...state,
        energy: action.energy,
        energyDate: toDateKey(new Date()),
      }
    case "add-tasks": {
      const now = Date.now()
      const created: Task[] = action.tasks.map((t, i) => ({
        ...t,
        id: uid(),
        status: action.status,
        createdAt: now + i,
      }))
      return { ...state, tasks: [...created, ...state.tasks] }
    }
    case "set-status":
      return {
        ...state,
        tasks: state.tasks.map((t) =>
          t.id === action.id ? { ...t, status: action.status } : t
        ),
      }
    case "complete":
      return {
        ...state,
        focusTaskId:
          state.focusTaskId === action.id ? null : state.focusTaskId,
        tasks: state.tasks.map((t) =>
          t.id === action.id
            ? { ...t, status: "done", completedAt: Date.now() }
            : t
        ),
      }
    case "delete":
      return {
        ...state,
        focusTaskId:
          state.focusTaskId === action.id ? null : state.focusTaskId,
        tasks: state.tasks.filter((t) => t.id !== action.id),
      }
    case "start-focus":
      return { ...state, focusTaskId: action.id, view: "focus" }
    case "end-focus":
      return { ...state, focusTaskId: null }
  }
}

interface OttoContextValue {
  state: OttoState
  dispatch: React.Dispatch<Action>
}

const OttoContext = React.createContext<OttoContextValue | undefined>(undefined)

export function OttoProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = React.useReducer(reducer, undefined, () => ({
    ...loadPersisted(),
    view: "briefing" as View,
    focusTaskId: null,
  }))

  React.useEffect(() => {
    const persisted: PersistedState = {
      tasks: state.tasks,
      energy: state.energy,
      energyDate: state.energyDate,
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted))
  }, [state.tasks, state.energy, state.energyDate])

  const value = React.useMemo(() => ({ state, dispatch }), [state])
  return <OttoContext.Provider value={value}>{children}</OttoContext.Provider>
}

export function useOtto() {
  const ctx = React.useContext(OttoContext)
  if (!ctx) throw new Error("useOtto must be used within OttoProvider")
  return ctx
}
