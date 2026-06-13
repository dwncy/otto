/* eslint-disable react-refresh/only-export-components */
import * as React from "react"

import { api, subscribe, type AppState } from "./api"
import type { Energy } from "./types"

export type View =
  | "briefing"
  | "capture"
  | "desk"
  | "study"
  | "dossier"
  | "focus"
  | "ledger"

const MIGRATION_KEY = "otto-migrated-v2"
const LEGACY_KEY = "otto-state-v1"

interface OttoState extends AppState {
  view: View
  focusTaskId: string | null
  energy: Energy
  engine: string
  loaded: boolean
}

const EMPTY: AppState = {
  tasks: [],
  jobs: [],
  artifacts: [],
  plan: null,
  dossier: [],
  events: [],
}

interface OttoContextValue {
  state: OttoState
  setView: (view: View) => void
  setEnergy: (energy: Energy) => void
  startFocus: (id: string) => void
  endFocus: () => void
  refresh: () => Promise<void>
}

const OttoContext = React.createContext<OttoContextValue | undefined>(undefined)

/** One-time migration of v1 localStorage tasks into the server (PRD §06). */
async function migrateLegacy() {
  if (localStorage.getItem(MIGRATION_KEY)) return
  try {
    const raw = localStorage.getItem(LEGACY_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed.tasks) && parsed.tasks.length) {
        await api.migrate(parsed.tasks)
      }
    }
  } catch {
    // best-effort; never block boot
  }
  localStorage.setItem(MIGRATION_KEY, "1")
}

export function OttoProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = React.useState<OttoState>({
    ...EMPTY,
    view: "briefing",
    focusTaskId: null,
    energy: "medium",
    engine: "…",
    loaded: false,
  })

  const refresh = React.useCallback(async () => {
    try {
      const s = await api.state()
      setState((prev) => ({ ...prev, ...s, loaded: true }))
    } catch {
      setState((prev) => ({ ...prev, loaded: true }))
    }
  }, [])

  React.useEffect(() => {
    let unsub = () => {}
    ;(async () => {
      await migrateLegacy()
      try {
        const h = await api.health()
        setState((prev) => ({ ...prev, engine: h.engine }))
      } catch {
        setState((prev) => ({ ...prev, engine: "offline" }))
      }
      await refresh()
      // SSE: any job transition or entity change re-pulls state. Simple and
      // correct for a single user; avoids fiddly client-side merging.
      unsub = subscribe(() => {
        refresh()
      })
    })()
    return () => unsub()
  }, [refresh])

  const value = React.useMemo<OttoContextValue>(
    () => ({
      state,
      setView: (view) => setState((p) => ({ ...p, view })),
      setEnergy: (energy) => setState((p) => ({ ...p, energy })),
      startFocus: (id) => setState((p) => ({ ...p, focusTaskId: id, view: "focus" })),
      endFocus: () => setState((p) => ({ ...p, focusTaskId: null })),
      refresh,
    }),
    [state, refresh]
  )

  return <OttoContext.Provider value={value}>{children}</OttoContext.Provider>
}

export function useOtto() {
  const ctx = React.useContext(OttoContext)
  if (!ctx) throw new Error("useOtto must be used within OttoProvider")
  return ctx
}
