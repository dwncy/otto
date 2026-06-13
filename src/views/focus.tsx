import * as React from "react"
import {
  CheckFatIcon,
  HandPalmIcon,
  PauseIcon,
  PlayIcon,
  SparkleIcon,
  XIcon,
} from "@phosphor-icons/react"
import { AnimatePresence, motion } from "motion/react"
import { toast } from "sonner"

import { SectionRule } from "@/components/section-rule"
import { OttoMark } from "@/views/briefing"
import { Typewriter } from "@/components/typewriter"
import { Button } from "@/components/ui/button"
import { shrinkRemote } from "@/lib/api"
import { bigCelebrate } from "@/lib/celebrate"
import { CELEBRATIONS, deliberate, pickNextAction, shrinkTask } from "@/lib/otto"
import { useOtto } from "@/lib/store"

const SESSION_SECONDS = 25 * 60

export function FocusView() {
  const { state } = useOtto()
  const task = state.tasks.find((t) => t.id === state.focusTaskId)
  return task ? <FocusSession taskId={task.id} /> : <FocusPicker />
}

function FocusPicker() {
  const { state, dispatch } = useOtto()
  const candidates = state.tasks.filter((t) => t.status === "today")

  async function ottoChooses() {
    const rec = await deliberate(pickNextAction(state.tasks, state.energy), 600)
    if (rec) dispatch({ type: "start-focus", id: rec.task.id })
    else
      toast("Nothing to focus on yet.", {
        description: "Capture something first — I can't aim at an empty list.",
      })
  }

  return (
    <div className="space-y-8">
      <SectionRule label="Choose your target" />
      <div className="flex flex-col items-center gap-6 py-6">
        <p className="font-heading max-w-md text-center text-xl leading-relaxed italic">
          One task. Twenty-five minutes. The rest of the world can form an
          orderly queue.
        </p>
        <Button size="lg" onClick={ottoChooses}>
          <SparkleIcon weight="duotone" />
          Let Otto choose for me
        </Button>
      </div>
      {candidates.length > 0 && (
        <div>
          <SectionRule label="Or pick by hand" />
          <ul className="pt-2">
            {candidates.map((t) => (
              <li key={t.id} className="border-b border-border/70 last:border-0">
                <button
                  className="w-full px-2 py-3 text-left text-sm transition-colors hover:bg-muted/50"
                  onClick={() => dispatch({ type: "start-focus", id: t.id })}
                >
                  {t.title}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function FocusSession({ taskId }: { taskId: string }) {
  const { state, dispatch } = useOtto()
  const task = state.tasks.find((t) => t.id === taskId)!

  const [remaining, setRemaining] = React.useState(SESSION_SECONDS)
  const [running, setRunning] = React.useState(true)
  const [advice, setAdvice] = React.useState<string | null>(null)
  const [stuckThinking, setStuckThinking] = React.useState(false)
  const remainingRef = React.useRef(SESSION_SECONDS)

  React.useEffect(() => {
    if (!running) return
    const id = setInterval(() => {
      const next = Math.max(0, remainingRef.current - 1)
      remainingRef.current = next
      setRemaining(next)
      if (next === 0) {
        clearInterval(id)
        setRunning(false)
        toast("Time. Pencils down — or one more round if you're in flow.", {
          description: "Either way, log the win before you wander off.",
        })
      }
    }, 1000)
    return () => clearInterval(id)
  }, [running])

  const mins = String(Math.floor(remaining / 60)).padStart(2, "0")
  const secs = String(remaining % 60).padStart(2, "0")
  const progress = 1 - remaining / SESSION_SECONDS

  function finish() {
    dispatch({ type: "complete", id: task.id })
    dispatch({ type: "navigate", view: "briefing" })
    bigCelebrate()
    toast(CELEBRATIONS[Math.floor(Math.random() * CELEBRATIONS.length)])
  }

  async function imStuck() {
    setStuckThinking(true)
    // Real brain first (Codex via the Express proxy); canned tips as backup.
    const tip =
      (await shrinkRemote(task)) ?? (await deliberate(shrinkTask(task), 800))
    setStuckThinking(false)
    setAdvice(tip)
  }

  return (
    <div className="flex flex-col items-center gap-8 py-4">
      <p className="text-[11px] tracking-[0.3em] text-muted-foreground uppercase">
        Now focusing on
      </p>
      <h2 className="font-heading max-w-xl text-center text-3xl leading-snug text-balance">
        {task.title}
      </h2>

      {/* Timer ring */}
      <div className="relative flex size-56 items-center justify-center">
        <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90">
          <circle
            cx="50"
            cy="50"
            r="46"
            fill="none"
            strokeWidth="1.5"
            className="stroke-border"
          />
          <circle
            cx="50"
            cy="50"
            r="46"
            fill="none"
            strokeWidth="2.5"
            strokeLinecap="round"
            className="stroke-primary transition-[stroke-dashoffset] duration-1000 ease-linear"
            strokeDasharray={2 * Math.PI * 46}
            strokeDashoffset={2 * Math.PI * 46 * (1 - progress)}
          />
        </svg>
        <div className="text-center">
          <div className="font-mono text-5xl font-light tabular-nums">
            {mins}:{secs}
          </div>
          <div className="mt-1 text-[10px] tracking-[0.3em] text-muted-foreground uppercase">
            {running ? "in session" : remaining === 0 ? "time" : "paused"}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button
          size="lg"
          variant="outline"
          onClick={() => setRunning((r) => !r)}
          disabled={remaining === 0}
        >
          {running ? <PauseIcon /> : <PlayIcon />}
          {running ? "Pause" : "Resume"}
        </Button>
        <Button size="lg" variant="outline" onClick={imStuck} disabled={stuckThinking}>
          <HandPalmIcon weight="duotone" />
          {stuckThinking ? "Otto is thinking…" : "I'm stuck"}
        </Button>
        <Button size="lg" onClick={finish}>
          <CheckFatIcon weight="duotone" />
          Done — log the win
        </Button>
        <Button
          size="icon-lg"
          variant="ghost"
          title="Abandon session"
          onClick={() => dispatch({ type: "end-focus" })}
        >
          <XIcon />
        </Button>
      </div>

      <AnimatePresence>
        {advice && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="flex max-w-lg items-start gap-3 rounded-lg border border-primary/40 bg-primary/5 p-4"
          >
            <OttoMark className="size-8 text-sm" />
            <p className="pt-1 text-sm leading-relaxed italic">
              <Typewriter text={advice} />
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
