import { CircleIcon, FlameIcon } from "@phosphor-icons/react"

import { Kbd } from "@/components/ui/kbd"
import { computeStreak } from "@/lib/otto"
import { useOtto, type View } from "@/lib/store"
import { cn } from "@/lib/utils"

const SECTIONS: { view: View; label: string }[] = [
  { view: "briefing", label: "The Briefing" },
  { view: "capture", label: "Capture" },
  { view: "desk", label: "The Desk" },
  { view: "study", label: "The Study" },
  { view: "dossier", label: "The Dossier" },
  { view: "ledger", label: "The Ledger" },
]

export function Masthead() {
  const { state, setView } = useOtto()
  const streak = computeStreak(state.tasks)
  const inboxCount = state.tasks.filter((t) => t.status === "inbox").length
  const deskCount = state.artifacts.filter((a) => a.status === "delivered" || a.status === "failed").length

  const dateline = new Date().toLocaleDateString(undefined, {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  })

  return (
    <header className="border-b-2 border-double border-foreground/60">
      <div className="mx-auto max-w-3xl px-6">
        <div className="flex items-baseline justify-between pt-6 text-[11px] tracking-[0.2em] text-muted-foreground uppercase">
          <span>{dateline}</span>
          <span className="hidden items-center gap-1 sm:inline-flex">
            <Kbd>⌘K</Kbd> commands · <Kbd>D</Kbd> lights
          </span>
        </div>

        <div className="flex flex-col items-center py-4">
          <h1 className="font-heading text-5xl font-black tracking-[0.18em] sm:text-6xl">OTTO</h1>
          <p className="mt-1 flex items-center gap-2 text-[11px] tracking-[0.35em] text-muted-foreground uppercase">
            Your chief of staff
            <EngineStatus engine={state.engine} />
          </p>
        </div>

        <nav className="flex flex-wrap items-center justify-center gap-0 border-t border-border">
          {SECTIONS.map((s, i) => (
            <button
              key={s.view}
              onClick={() => setView(s.view)}
              className={cn(
                "relative px-3 py-2.5 text-[12px] tracking-[0.14em] uppercase transition-colors sm:px-4",
                i > 0 && "border-l border-border",
                state.view === s.view ? "font-bold text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {s.label}
              {s.view === "capture" && inboxCount > 0 && <Pip>{inboxCount}</Pip>}
              {s.view === "desk" && deskCount > 0 && <Pip>{deskCount}</Pip>}
              {state.view === s.view && <span className="absolute inset-x-3 bottom-0 h-0.5 bg-primary" />}
            </button>
          ))}
          {streak > 0 && (
            <span className="ml-2 hidden items-center gap-1 border-l border-border py-2.5 pl-4 text-[11px] tracking-widest text-muted-foreground uppercase sm:inline-flex">
              <FlameIcon weight="fill" className="size-3.5 text-destructive" />
              {streak}-day streak
            </span>
          )}
        </nav>
      </div>
    </header>
  )
}

function Pip({ children }: { children: React.ReactNode }) {
  return (
    <span className="absolute top-1.5 right-0 flex size-4 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground tabular-nums">
      {children}
    </span>
  )
}

function EngineStatus({ engine }: { engine: string }) {
  const codex = engine === "codex"
  const offline = engine === "offline"
  return (
    <span
      className="inline-flex items-center gap-1 normal-case"
      title={
        codex
          ? "Codex runtime reachable"
          : offline
            ? "Server unreachable"
            : "Running on the fallback engine (Codex unreachable)"
      }
    >
      <CircleIcon
        weight="fill"
        className={cn("size-2", codex ? "text-emerald-500" : offline ? "text-destructive" : "text-amber-500")}
      />
      <span className="text-[10px] tracking-[0.2em]">{engine}</span>
    </span>
  )
}
