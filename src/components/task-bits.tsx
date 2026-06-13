import {
  BarbellIcon,
  BroomIcon,
  CloudMoonIcon,
  LightningIcon,
  ShoppingBagIcon,
} from "@phosphor-icons/react"

import { Badge } from "@/components/ui/badge"
import { toDateKey } from "@/lib/otto"
import { KIND_LABEL, type Energy, type Task, type TaskKind } from "@/lib/types"
import { cn } from "@/lib/utils"

const KIND_ICON: Record<TaskKind, React.ReactNode> = {
  deep: <BarbellIcon weight="duotone" />,
  quick: <LightningIcon weight="duotone" />,
  admin: <BroomIcon weight="duotone" />,
  errand: <ShoppingBagIcon weight="duotone" />,
  someday: <CloudMoonIcon weight="duotone" />,
}

export function KindBadge({ kind }: { kind: TaskKind }) {
  return (
    <Badge variant="secondary" className="gap-1 font-normal">
      {KIND_ICON[kind]}
      {KIND_LABEL[kind]}
    </Badge>
  )
}

export function EnergyDots({ energy }: { energy: Energy }) {
  const level = energy === "low" ? 1 : energy === "medium" ? 2 : 3
  return (
    <span
      className="inline-flex items-center gap-0.5"
      title={`${energy} energy`}
    >
      {[1, 2, 3].map((i) => (
        <span
          key={i}
          className={cn(
            "size-1.5 rounded-full",
            i <= level ? "bg-primary" : "bg-border"
          )}
        />
      ))}
    </span>
  )
}

export function DueLabel({ due }: { due?: string }) {
  if (!due) return null
  const today = toDateKey(new Date())
  const label =
    due < today ? "overdue" : due === today ? "due today" : `due ${formatDue(due)}`
  return (
    <span
      className={cn(
        "text-xs tracking-wide uppercase",
        due <= today ? "font-semibold text-destructive" : "text-muted-foreground"
      )}
    >
      {label}
    </span>
  )
}

function formatDue(due: string) {
  const [y, m, d] = due.split("-").map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  })
}

export function MinutesLabel({ task }: { task: Task }) {
  const t =
    task.minutes >= 60
      ? `${Math.round(task.minutes / 30) / 2}h`
      : `${task.minutes}m`
  return <span className="text-xs text-muted-foreground tabular-nums">{t}</span>
}
