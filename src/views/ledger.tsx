import * as React from "react"
import { motion } from "motion/react"

import { SectionRule } from "@/components/section-rule"
import { KindBadge } from "@/components/task-bits"
import { Typewriter } from "@/components/typewriter"
import { OttoMark } from "@/views/briefing"
import { computeStreak, dateKeyOffset, reviewObservation, toDateKey } from "@/lib/otto"
import { useOtto } from "@/lib/store"

export function LedgerView() {
  const { state } = useOtto()
  const done = React.useMemo(
    () =>
      state.tasks
        .filter((t) => t.status === "done")
        .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)),
    [state.tasks]
  )

  const observations = React.useMemo(
    () => reviewObservation(state.tasks),
    [state.tasks]
  )
  const streak = computeStreak(state.tasks)

  // Last 7 days of completions
  const { days, max, weekTotal, minutesReclaimed } = React.useMemo(() => {
    const days = Array.from({ length: 7 }, (_, i) => {
      const key = dateKeyOffset(i - 6)
      const count = done.filter(
        (t) => t.completedAt && toDateKey(new Date(t.completedAt)) === key
      ).length
      const [y, m, d] = key.split("-").map(Number)
      return {
        key,
        count,
        label: new Date(y, m - 1, d).toLocaleDateString(undefined, {
          weekday: "narrow",
        }),
      }
    })
    return {
      days,
      max: Math.max(1, ...days.map((d) => d.count)),
      weekTotal: days.reduce((s, d) => s + d.count, 0),
      minutesReclaimed: done
        .filter(
          (t) =>
            t.completedAt &&
            toDateKey(new Date(t.completedAt)) >= dateKeyOffset(-6)
        )
        .reduce((s, t) => s + t.minutes, 0),
    }
  }, [done])

  return (
    <div className="space-y-10">
      {/* Otto's reading of the week */}
      <div className="flex items-start gap-4">
        <OttoMark />
        <div className="space-y-2 pt-1">
          {observations.map((line, i) => (
            <p
              key={i}
              className="font-heading text-lg leading-relaxed text-pretty italic"
            >
              {i === 0 ? <Typewriter text={line} /> : line}
            </p>
          ))}
        </div>
      </div>

      {/* Figures */}
      <section>
        <SectionRule label="The figures" />
        <div className="grid grid-cols-3 divide-x divide-border pt-4 text-center">
          <Figure value={weekTotal} label="finished this week" />
          <Figure
            value={
              minutesReclaimed >= 60
                ? `${Math.round(minutesReclaimed / 6) / 10}h`
                : `${minutesReclaimed}m`
            }
            label="attention reclaimed"
          />
          <Figure value={streak} label="day streak" />
        </div>
      </section>

      {/* Seven day chart */}
      <section>
        <SectionRule label="The last seven days" />
        <div className="flex h-36 items-end justify-between gap-2 pt-6 sm:gap-4">
          {days.map((d, i) => (
            <div key={d.key} className="flex flex-1 flex-col items-center gap-2">
              <span className="text-xs text-muted-foreground tabular-nums">
                {d.count > 0 ? d.count : ""}
              </span>
              <motion.div
                initial={{ height: 0 }}
                animate={{ height: `${(d.count / max) * 80 + 4}px` }}
                transition={{ delay: i * 0.06, type: "spring", bounce: 0 }}
                className={
                  d.count > 0
                    ? "w-full max-w-12 rounded-t-sm bg-primary"
                    : "w-full max-w-12 rounded-t-sm bg-border"
                }
              />
              <span className="text-[10px] tracking-widest text-muted-foreground uppercase">
                {d.label}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Wins log */}
      <section>
        <SectionRule label="The record" />
        {done.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground italic">
            The ledger awaits its first entry.
          </p>
        ) : (
          <ul className="pt-2">
            {done.slice(0, 20).map((task) => (
              <li
                key={task.id}
                className="flex items-center gap-3 border-b border-border/50 py-2.5 text-sm last:border-0"
              >
                <span className="text-muted-foreground/60">✓</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground line-through decoration-border">
                  {task.title}
                </span>
                <KindBadge kind={task.kind} />
                <span className="w-20 text-right text-xs text-muted-foreground tabular-nums">
                  {task.completedAt
                    ? new Date(task.completedAt).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })
                    : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function Figure({ value, label }: { value: React.ReactNode; label: string }) {
  return (
    <div className="px-2">
      <div className="font-heading text-4xl tabular-nums">{value}</div>
      <div className="mt-1 text-[10px] tracking-[0.2em] text-muted-foreground uppercase">
        {label}
      </div>
    </div>
  )
}
