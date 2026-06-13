import { SpinnerGapIcon, TrayIcon, CheckCircleIcon, WarningIcon } from "@phosphor-icons/react"
import { AnimatePresence, motion } from "motion/react"

import { useOtto } from "@/lib/store"
import type { Job } from "@/lib/types"
import { cn } from "@/lib/utils"

const JOB_LABEL: Record<string, string> = {
  parse: "Reading your brain dump",
  pick: "Choosing your next move",
  shrink: "Shrinking a task",
  delegation: "Drafting on the Desk",
  plan: "Composing the day plan",
  reflection: "Reflecting on the week",
  briefing: "Writing the Morning Post",
  chat: "Composing a reply",
}

/** The job tray: "Otto is in the study…". Lives off the SSE-fed job list. */
export function JobTray() {
  const { state } = useOtto()
  const live = state.jobs.filter((j) => j.status === "queued" || j.status === "running")
  const recent = state.jobs
    .filter((j) => j.status === "delivered" || j.status === "failed")
    .slice(0, 1)

  const show = live.length > 0 || recent.length > 0
  if (!show) return null

  return (
    <div className="pointer-events-none fixed right-4 bottom-20 z-40 flex w-72 flex-col gap-2">
      <AnimatePresence initial={false}>
        {live.map((job) => (
          <TrayCard key={job.id} job={job} active />
        ))}
        {live.length === 0 &&
          recent.map((job) => <TrayCard key={job.id} job={job} active={false} />)}
      </AnimatePresence>
    </div>
  )
}

function TrayCard({ job, active }: { job: Job; active: boolean }) {
  const label = JOB_LABEL[job.type] ?? job.type
  const failed = job.status === "failed"
  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 24 }}
      className={cn(
        "pointer-events-auto flex items-center gap-3 rounded-md border bg-card px-3 py-2.5 shadow-sm",
        failed && "border-destructive/50"
      )}
    >
      {active ? (
        <SpinnerGapIcon className="size-4 shrink-0 animate-spin text-primary" />
      ) : failed ? (
        <WarningIcon weight="fill" className="size-4 shrink-0 text-destructive" />
      ) : (
        <CheckCircleIcon weight="fill" className="size-4 shrink-0 text-primary" />
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium">{label}</p>
        <p className="text-[10px] tracking-widest text-muted-foreground uppercase">
          {active ? (
            <span className="inline-flex items-center gap-1">
              <TrayIcon className="size-3" /> Otto is in the study…
            </span>
          ) : failed ? (
            "Landed on the Desk with a note"
          ) : (
            "Delivered"
          )}
        </p>
      </div>
    </motion.div>
  )
}
