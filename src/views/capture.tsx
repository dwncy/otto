import * as React from "react"
import {
  ArrowBendUpRightIcon,
  CalendarCheckIcon,
  SparkleIcon,
  TrashIcon,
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
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { parseRemote } from "@/lib/api"
import { deliberate, parseBrainDump, TRIAGE_LINES } from "@/lib/otto"
import { useOtto } from "@/lib/store"

const PLACEHOLDER = `Empty your head. One thought per line — messy is fine.

call the dentist tomorrow
write proposal for the agency rebrand!!
buy stamps and drop off the package
someday: learn woodworking
invoice acme corp by friday`

export function CaptureView() {
  const { state, dispatch } = useOtto()
  const [text, setText] = React.useState("")
  const [parsing, setParsing] = React.useState(false)
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)

  const inbox = state.tasks.filter((t) => t.status === "inbox")

  React.useEffect(() => {
    textareaRef.current?.focus()
  }, [])

  async function handDump() {
    if (!text.trim()) return
    setParsing(true)

    // Real brain first (Codex via the Express proxy); local heuristics as backup.
    let parsed = await parseRemote(text)
    const engine = parsed ? "Codex" : "local heuristics"
    if (!parsed) parsed = await deliberate(parseBrainDump(text), 900)

    dispatch({ type: "add-tasks", tasks: parsed, status: "inbox" })
    setParsing(false)
    setText("")
    toast(TRIAGE_LINES[Math.floor(Math.random() * TRIAGE_LINES.length)], {
      description: `${parsed.length} ${parsed.length === 1 ? "item" : "items"} structured by ${engine}, waiting below.`,
    })
  }

  return (
    <div className="space-y-10">
      <section>
        <SectionRule label="Brain dump" />
        <p className="pt-4 pb-3 text-sm text-muted-foreground italic">
          Don't organize. Don't prioritize. Just get it out of your head —
          deciphering it is my job.
        </p>
        <Textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") handDump()
          }}
          placeholder={PLACEHOLDER}
          className="min-h-44 text-base leading-relaxed"
        />
        <div className="flex items-center justify-between pt-3">
          <span className="text-xs text-muted-foreground">⌘↵ to submit</span>
          <Button size="lg" onClick={handDump} disabled={parsing || !text.trim()}>
            <SparkleIcon
              weight="duotone"
              className={parsing ? "animate-spin [animation-duration:2.5s]" : ""}
            />
            {parsing ? "Otto is reading…" : "Hand it to Otto"}
          </Button>
        </div>
      </section>

      <section>
        <SectionRule
          label={`The inbox — ${inbox.length} awaiting verdict`}
        />
        {inbox.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground italic">
            Inbox zero. A rare and beautiful sight — I've made a note of the
            date.
          </p>
        ) : (
          <ul className="pt-2">
            <AnimatePresence initial={false}>
              {inbox.map((task) => (
                <motion.li
                  key={task.id}
                  layout
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: 32 }}
                  className="flex flex-col gap-2 border-b border-border/70 py-3 last:border-0 sm:flex-row sm:items-center sm:gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">{task.title}</p>
                    <div className="mt-1 flex items-center gap-2">
                      <KindBadge kind={task.kind} />
                      <EnergyDots energy={task.energy} />
                      <MinutesLabel task={task} />
                      <DueLabel due={task.due} />
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <Button
                      size="sm"
                      onClick={() =>
                        dispatch({
                          type: "set-status",
                          id: task.id,
                          status: "today",
                        })
                      }
                    >
                      <CalendarCheckIcon />
                      Today
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        dispatch({
                          type: "set-status",
                          id: task.id,
                          status: "later",
                        })
                      }
                    >
                      <ArrowBendUpRightIcon />
                      Later
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      title="Discard"
                      onClick={() => dispatch({ type: "delete", id: task.id })}
                    >
                      <TrashIcon />
                    </Button>
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </section>

      <LaterShelf />
    </div>
  )
}

function LaterShelf() {
  const { state, dispatch } = useOtto()
  const later = state.tasks.filter((t) => t.status === "later")
  if (later.length === 0) return null

  return (
    <section>
      <SectionRule label={`The shelf — ${later.length} for later`} />
      <ul className="pt-2">
        {later.map((task) => (
          <li
            key={task.id}
            className="group flex items-center gap-3 border-b border-border/50 py-2.5 text-sm text-muted-foreground last:border-0"
          >
            <span className="min-w-0 flex-1 truncate">{task.title}</span>
            <KindBadge kind={task.kind} />
            <Button
              size="sm"
              variant="ghost"
              className="opacity-0 transition-opacity group-hover:opacity-100"
              onClick={() =>
                dispatch({ type: "set-status", id: task.id, status: "today" })
              }
            >
              Pull into today
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
