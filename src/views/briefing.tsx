import * as React from "react"
import {
  BatteryFullIcon,
  BatteryLowIcon,
  BatteryMediumIcon,
  CalendarBlankIcon,
  CheckIcon,
  CrosshairIcon,
  SparkleIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react"
import { AnimatePresence, motion } from "motion/react"
import { toast } from "sonner"

import { SectionRule } from "@/components/section-rule"
import { MorningPost } from "@/components/morning-post"
import { DueLabel, EnergyDots, KindBadge, MinutesLabel } from "@/components/task-bits"
import { Typewriter } from "@/components/typewriter"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { api } from "@/lib/api"
import { CELEBRATIONS, emptyTodayLine, greeting } from "@/lib/otto"
import { useOtto } from "@/lib/store"
import { ENERGY_LABEL, type Energy, type Plan, type Task } from "@/lib/types"
import { cn } from "@/lib/utils"
import { celebrate } from "@/lib/celebrate"

const ENERGY_OPTIONS: { value: Energy; icon: React.ReactNode; hint: string }[] = [
  { value: "low", icon: <BatteryLowIcon weight="duotone" />, hint: "Running on fumes" },
  { value: "medium", icon: <BatteryMediumIcon weight="duotone" />, hint: "Steady enough" },
  { value: "high", icon: <BatteryFullIcon weight="duotone" />, hint: "Firing on all cylinders" },
]

export function BriefingView() {
  const { state, setEnergy, startFocus, refresh } = useOtto()
  const greetLine = React.useMemo(() => greeting(), [])
  const [pick, setPick] = React.useState<{ task: Task; pitch: string } | null>(null)
  const [picking, setPicking] = React.useState(false)

  const todayTasks = state.tasks.filter((t) => t.status === "today")
  const plan = state.plan

  async function completeTask(id: string) {
    await api.updateTask(id, { status: "done" })
    celebrate()
    toast(CELEBRATIONS[Math.floor(Math.random() * CELEBRATIONS.length)])
    refresh()
    if (pick?.task.id === id) setPick(null)
  }

  async function askOtto() {
    setPicking(true)
    setPick(null)
    await api.pick(state.energy)
    // The pick job delivers over SSE; poll the latest pick result briefly.
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 400))
      const jobs = await api.jobs()
      const job = jobs.find((j) => j.type === "pick" && j.status === "delivered")
      if (job) {
        const r = job.result as { taskId: string | null; pitch: string }
        const task = state.tasks.find((t) => t.id === r.taskId)
        if (task) setPick({ task, pitch: r.pitch })
        else toast(emptyTodayLine())
        break
      }
    }
    setPicking(false)
  }

  async function buildPlan() {
    await api.buildPlan()
    toast("Composing the day plan…", { description: "It'll appear here when it's ready." })
  }

  async function replan() {
    await api.replan()
    toast("The day got away from you — no judgment.", { description: "Here's what's left, starting now." })
    refresh()
  }

  return (
    <div className="space-y-10">
      <div className="flex items-start gap-4">
        <OttoMark />
        <p className="font-heading min-h-12 pt-1 text-lg leading-relaxed text-pretty italic sm:text-xl">
          <Typewriter text={greetLine} />
        </p>
      </div>

      <MorningPost />

      <section>
        <SectionRule label="Today's conditions" />
        <div className="flex flex-wrap items-center gap-2 pt-4">
          <span className="mr-2 text-sm text-muted-foreground">How's the engine?</span>
          {ENERGY_OPTIONS.map((opt) => (
            <Button
              key={opt.value}
              variant={state.energy === opt.value ? "default" : "outline"}
              size="lg"
              onClick={() => { setEnergy(opt.value); setPick(null) }}
              title={opt.hint}
            >
              {opt.icon}
              {ENERGY_LABEL[opt.value]}
            </Button>
          ))}
        </div>
      </section>

      {/* The Day Plan — the Briefing centerpiece (PRD F2). */}
      <section>
        <div className="flex items-center justify-between">
          <SectionRule label="The Day Plan" />
        </div>
        <div className="pt-4">
          {plan && plan.blocks.length > 0 ? (
            <DayPlan plan={plan} onReplan={replan} onFocus={startFocus} onComplete={completeTask} />
          ) : (
            <button
              onClick={buildPlan}
              className="group flex h-28 w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-primary/50 transition-colors hover:border-primary hover:bg-primary/5"
            >
              <CalendarBlankIcon weight="duotone" className="size-6 text-primary" />
              <span className="font-heading text-lg italic">Compose today's plan</span>
              <span className="text-xs tracking-widest text-muted-foreground uppercase">
                Time-blocked around your calendar
              </span>
            </button>
          )}
        </div>
      </section>

      {/* The One Thing (async pick). */}
      <section>
        <SectionRule label="The one thing" />
        <div className="pt-4">
          <AnimatePresence mode="wait">
            {picking ? (
              <motion.div key="thinking" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                className="flex h-28 items-center justify-center gap-3 rounded-lg border border-dashed text-muted-foreground">
                <SparkleIcon className="size-4 animate-spin [animation-duration:2.5s]" />
                <span className="text-sm italic">Otto is choosing…</span>
              </motion.div>
            ) : pick ? (
              <motion.div key={pick.task.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
                <Card className="border-primary/40 bg-gradient-to-br from-primary/5 to-transparent">
                  <CardContent className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <KindBadge kind={pick.task.kind} />
                      <EnergyDots energy={pick.task.energy} />
                      <MinutesLabel task={pick.task} />
                      <DueLabel due={pick.task.due} />
                    </div>
                    <h3 className="font-heading text-2xl leading-snug text-balance">{pick.task.title}</h3>
                    <p className="text-sm leading-relaxed text-muted-foreground italic">“{pick.pitch}”</p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button size="lg" onClick={() => startFocus(pick.task.id)}>
                        <CrosshairIcon weight="bold" /> Lock in — start focus
                      </Button>
                      <Button size="lg" variant="ghost" onClick={() => completeTask(pick.task.id)}>
                        <CheckIcon /> Already did it
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            ) : (
              <motion.button key="ask" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={askOtto}
                className="group flex h-28 w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-primary/50 transition-colors hover:border-primary hover:bg-primary/5">
                <SparkleIcon weight="duotone" className="size-6 text-primary transition-transform group-hover:scale-125" />
                <span className="font-heading text-lg italic">“Otto, what should I do right now?”</span>
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </section>

      <section>
        <SectionRule label={`Today's lineup — ${todayTasks.length} item${todayTasks.length === 1 ? "" : "s"}`} />
        <div className="pt-2">
          {todayTasks.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground italic">{emptyTodayLine()}</p>
          ) : (
            <ol>
              {todayTasks.map((task, i) => (
                <li key={task.id} className="group flex items-center gap-4 border-b border-border/70 py-3 last:border-0">
                  <span className="font-heading w-6 text-right text-2xl text-muted-foreground/50 tabular-nums select-none">{i + 1}</span>
                  <button onClick={() => completeTask(task.id)}
                    className="flex size-5 shrink-0 items-center justify-center rounded-full border border-muted-foreground/40 transition-colors hover:border-primary hover:bg-primary hover:text-primary-foreground" title="Mark done">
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
                  <Button variant="ghost" size="sm" className="opacity-0 transition-opacity group-hover:opacity-100" onClick={() => startFocus(task.id)}>
                    <CrosshairIcon /> Focus
                  </Button>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>
    </div>
  )
}

function DayPlan({
  plan,
  onReplan,
  onFocus,
  onComplete,
}: {
  plan: Plan
  onReplan: () => void
  onFocus: (id: string) => void
  onComplete: (id: string) => void
}) {
  return (
    <div className="space-y-4">
      {plan.intro && <p className="text-sm leading-relaxed text-muted-foreground italic">“{plan.intro}”</p>}
      <ol className="space-y-1.5">
        {plan.blocks.map((b, i) => (
          <li
            key={i}
            className={cn(
              "group flex items-start gap-3 rounded-md border px-3 py-2.5",
              b.kind === "event" ? "border-dashed bg-muted/30" : "bg-card"
            )}
          >
            <span className="font-heading w-20 shrink-0 text-sm tabular-nums text-muted-foreground">
              {b.start}–{b.end}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{b.title}</p>
              {b.why && <p className="text-xs text-muted-foreground italic">{b.why}</p>}
            </div>
            {b.taskId && (
              <div className="flex shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                <Button size="icon-sm" variant="ghost" title="Focus" onClick={() => onFocus(b.taskId!)}>
                  <CrosshairIcon />
                </Button>
                <Button size="icon-sm" variant="ghost" title="Mark done" onClick={() => onComplete(b.taskId!)}>
                  <CheckIcon />
                </Button>
              </div>
            )}
          </li>
        ))}
      </ol>
      <Button variant="outline" onClick={onReplan}>
        <WarningCircleIcon /> The day got away from me — replan from now
      </Button>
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
