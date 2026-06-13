import * as React from "react"
import {
  ArrowsClockwiseIcon,
  BatteryFullIcon,
  BatteryLowIcon,
  BatteryMediumIcon,
  CheckIcon,
  CrosshairIcon,
  SparkleIcon,
  TrayIcon,
} from "@phosphor-icons/react"
import { AnimatePresence, motion } from "motion/react"
import { toast } from "sonner"

import { SectionRule } from "@/components/section-rule"
import {
  DueLabel,
  EnergyDots,
  KindBadge,
  MinutesLabel,
} from "@/components/task-bits"
import { Typewriter } from "@/components/typewriter"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { nextActionRemote } from "@/lib/api"
import {
  CELEBRATIONS,
  deliberate,
  emptyTodayLine,
  greeting,
  pickNextAction,
  THINKING_LINES,
} from "@/lib/otto"
import { useOtto } from "@/lib/store"
import { ENERGY_LABEL, type Energy, type Recommendation } from "@/lib/types"
import { cn } from "@/lib/utils"
import { celebrate } from "@/lib/celebrate"

const ENERGY_OPTIONS: { value: Energy; icon: React.ReactNode; hint: string }[] =
  [
    {
      value: "low",
      icon: <BatteryLowIcon weight="duotone" />,
      hint: "Running on fumes",
    },
    {
      value: "medium",
      icon: <BatteryMediumIcon weight="duotone" />,
      hint: "Steady enough",
    },
    {
      value: "high",
      icon: <BatteryFullIcon weight="duotone" />,
      hint: "Firing on all cylinders",
    },
  ]

export function BriefingView() {
  const { state, dispatch } = useOtto()
  const [rec, setRec] = React.useState<Recommendation | null>(null)
  const [thinking, setThinking] = React.useState<string | null>(null)
  const greetLine = React.useMemo(() => greeting(), [])

  const todayTasks = state.tasks.filter((t) => t.status === "today")
  const inboxCount = state.tasks.filter((t) => t.status === "inbox").length
  const checkedIn = state.energyDate !== ""

  async function askOtto(excludeId?: string) {
    setThinking(
      THINKING_LINES[Math.floor(Math.random() * THINKING_LINES.length)]
    )
    const pool = state.tasks.filter((t) => t.id !== excludeId)

    // Real brain first (Codex via the Express proxy); local scorer as backup.
    let result: Recommendation | null = null
    const remote = await nextActionRemote(pool, state.energy)
    if (remote) {
      const task = remote.taskId
        ? pool.find((t) => t.id === remote.taskId)
        : undefined
      if (task) {
        result = { task, pitch: remote.pitch, reasons: remote.reasons }
      } else if (remote.taskId === null) {
        result = null // Codex confirmed there's nothing to pick.
      }
    }
    if (!result && remote?.taskId !== null) {
      result = await deliberate(pickNextAction(pool, state.energy))
    }

    setThinking(null)
    setRec(result)
    if (!result) toast(emptyTodayLine())
  }

  function completeTask(id: string) {
    dispatch({ type: "complete", id })
    celebrate()
    toast(CELEBRATIONS[Math.floor(Math.random() * CELEBRATIONS.length)])
    if (rec?.task.id === id) setRec(null)
  }

  return (
    <div className="space-y-10">
      {/* Otto speaks */}
      <div className="flex items-start gap-4">
        <OttoMark />
        <p className="font-heading min-h-12 pt-1 text-lg leading-relaxed text-pretty italic sm:text-xl">
          <Typewriter text={greetLine} />
        </p>
      </div>

      {/* Energy check-in */}
      <section>
        <SectionRule label="Today's conditions" />
        <div className="flex flex-wrap items-center gap-2 pt-4">
          <span className="mr-2 text-sm text-muted-foreground">
            {checkedIn
              ? "Energy on record:"
              : "Before I advise you — how's the engine?"}
          </span>
          {ENERGY_OPTIONS.map((opt) => (
            <Button
              key={opt.value}
              variant={
                checkedIn && state.energy === opt.value ? "default" : "outline"
              }
              size="lg"
              onClick={() => {
                dispatch({ type: "set-energy", energy: opt.value })
                setRec(null)
              }}
              title={opt.hint}
            >
              {opt.icon}
              {ENERGY_LABEL[opt.value]}
            </Button>
          ))}
        </div>
      </section>

      {/* The One Thing */}
      <section>
        <SectionRule label="The one thing" />
        <div className="pt-4">
          <AnimatePresence mode="wait">
            {thinking ? (
              <motion.div
                key="thinking"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex h-36 items-center justify-center gap-3 rounded-lg border border-dashed text-muted-foreground"
              >
                <SparkleIcon className="size-4 animate-spin [animation-duration:2.5s]" />
                <span className="text-sm italic">{thinking}</span>
              </motion.div>
            ) : rec ? (
              <motion.div
                key={rec.task.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
              >
                <Card className="border-primary/40 bg-gradient-to-br from-primary/5 to-transparent">
                  <CardContent className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <KindBadge kind={rec.task.kind} />
                      <EnergyDots energy={rec.task.energy} />
                      <MinutesLabel task={rec.task} />
                      <DueLabel due={rec.task.due} />
                    </div>
                    <h3 className="font-heading text-2xl leading-snug text-balance">
                      {rec.task.title}
                    </h3>
                    <p className="text-sm leading-relaxed text-muted-foreground italic">
                      “{rec.pitch}”
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        size="lg"
                        onClick={() =>
                          dispatch({ type: "start-focus", id: rec.task.id })
                        }
                      >
                        <CrosshairIcon weight="bold" />
                        Lock in — start focus
                      </Button>
                      <Button
                        size="lg"
                        variant="outline"
                        onClick={() => askOtto(rec.task.id)}
                      >
                        <ArrowsClockwiseIcon />
                        Not this one
                      </Button>
                      <Button
                        size="lg"
                        variant="ghost"
                        onClick={() => completeTask(rec.task.id)}
                      >
                        <CheckIcon />
                        Already did it
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            ) : (
              <motion.button
                key="ask"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => askOtto()}
                className="group flex h-36 w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-primary/50 transition-colors hover:border-primary hover:bg-primary/5"
              >
                <SparkleIcon
                  weight="duotone"
                  className="size-6 text-primary transition-transform group-hover:scale-125"
                />
                <span className="font-heading text-lg italic">
                  “Otto, what should I do right now?”
                </span>
                <span className="text-xs tracking-widest text-muted-foreground uppercase">
                  One click. One answer. No list-staring.
                </span>
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </section>

      {/* Today's lineup */}
      <section>
        <SectionRule
          label={`Today's lineup — ${todayTasks.length} item${todayTasks.length === 1 ? "" : "s"}`}
        />
        <div className="pt-2">
          {todayTasks.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground italic">
              {emptyTodayLine()}
            </p>
          ) : (
            <ol>
              <AnimatePresence initial={false}>
                {todayTasks.map((task, i) => (
                  <motion.li
                    key={task.id}
                    layout
                    exit={{ opacity: 0, x: 24 }}
                    className="group flex items-center gap-4 border-b border-border/70 py-3 last:border-0"
                  >
                    <span className="font-heading w-6 text-right text-2xl text-muted-foreground/50 tabular-nums select-none">
                      {i + 1}
                    </span>
                    <button
                      onClick={() => completeTask(task.id)}
                      className="flex size-5 shrink-0 items-center justify-center rounded-full border border-muted-foreground/40 transition-colors hover:border-primary hover:bg-primary hover:text-primary-foreground"
                      title="Mark done"
                    >
                      <CheckIcon className="size-3 opacity-0 transition-opacity group-hover:opacity-60" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{task.title}</p>
                      <div className="mt-0.5 flex items-center gap-2">
                        <EnergyDots energy={task.energy} />
                        <MinutesLabel task={task} />
                        <DueLabel due={task.due} />
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="opacity-0 transition-opacity group-hover:opacity-100"
                      onClick={() =>
                        dispatch({ type: "start-focus", id: task.id })
                      }
                    >
                      <CrosshairIcon />
                      Focus
                    </Button>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ol>
          )}
        </div>
      </section>

      {/* Inbox nudge */}
      {inboxCount > 0 && (
        <button
          onClick={() => dispatch({ type: "navigate", view: "capture" })}
          className="flex w-full items-center justify-between rounded-lg border bg-muted/40 px-4 py-3 text-sm transition-colors hover:bg-muted"
        >
          <span className="flex items-center gap-2">
            <TrayIcon weight="duotone" className="size-4" />
            {inboxCount} unsorted {inboxCount === 1 ? "thought" : "thoughts"} in
            the inbox
          </span>
          <span className="text-xs tracking-widest text-muted-foreground uppercase">
            Triage →
          </span>
        </button>
      )}
    </div>
  )
}

export function OttoMark({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "font-heading flex size-10 shrink-0 items-center justify-center rounded-full border-2 border-foreground text-lg font-black select-none",
        className
      )}
    >
      O
    </div>
  )
}
