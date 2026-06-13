import * as React from "react"
import { PaperPlaneRightIcon } from "@phosphor-icons/react"

import { SectionRule } from "@/components/section-rule"
import { OttoMark } from "@/views/briefing"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { api } from "@/lib/api"
import type { ChatMessage } from "@/lib/types"
import { cn } from "@/lib/utils"

/* The Study (PRD F5): correspondence, not chat. You leave Otto a note; the
 * reply arrives in tens of seconds, streamed. One resumed thread per day. */

export function StudyView() {
  const [history, setHistory] = React.useState<ChatMessage[]>([])
  const [draft, setDraft] = React.useState("")
  const [waiting, setWaiting] = React.useState(false)
  const bottomRef = React.useRef<HTMLDivElement>(null)

  const load = React.useCallback(async () => {
    try {
      const h = await api.chatHistory()
      setHistory(h)
      setWaiting((w) => (h.some((m) => m.role === "otto") ? false : w))
    } catch {
      /* offline */
    }
  }, [])

  React.useEffect(() => {
    // Async fetch; setState happens after the await, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
    // Poll for the streamed reply landing (SSE also triggers store refresh,
    // but chat history is view-local, so we poll while a reply is pending).
    const t = setInterval(load, 1500)
    return () => clearInterval(t)
  }, [load])

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [history])

  async function send() {
    if (!draft.trim()) return
    const msg = draft
    setDraft("")
    setWaiting(true)
    setHistory((h) => [...h, { id: "tmp", role: "user", text: msg, actions: [] }])
    await api.chat(msg)
    setTimeout(load, 400)
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-4">
        <OttoMark />
        <p className="font-heading pt-1 text-lg leading-relaxed italic sm:text-xl">
          The Study. Leave me a note — ask what your week looks like, or tell me to push everything non-urgent to Monday. I'll reply when I've thought it through, and I can act, not just chat.
        </p>
      </div>

      <SectionRule label="Correspondence" />

      <div className="min-h-48 space-y-4 pt-2">
        {history.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground italic">
            No correspondence today. The page is yours.
          </p>
        )}
        {history.map((m, i) => (
          <div key={m.id + i} className={cn("flex gap-3", m.role === "user" && "flex-row-reverse")}>
            {m.role === "otto" && <OttoMark className="size-8 text-base" />}
            <div
              className={cn(
                "max-w-[80%] rounded-lg px-4 py-2.5 text-sm leading-relaxed",
                m.role === "user" ? "bg-primary text-primary-foreground" : "border bg-card italic"
              )}
            >
              {m.text}
              {m.actions?.length > 0 && (
                <ul className="mt-2 space-y-0.5 border-t border-border/40 pt-2 text-[11px] not-italic">
                  {m.actions.map((a, j) => (
                    <li key={j} className={a.ok ? "text-muted-foreground" : "text-destructive"}>
                      {a.ok ? "✓" : "✕"} {a.tool}
                      {a.error ? ` — ${a.error}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ))}
        {waiting && (
          <p className="text-sm text-muted-foreground italic">Otto is composing a reply…</p>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="flex gap-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder="Leave Otto a note…"
        />
        <Button onClick={send} disabled={!draft.trim()}>
          <PaperPlaneRightIcon />
          Send
        </Button>
      </div>
    </div>
  )
}
