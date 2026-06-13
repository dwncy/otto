import * as React from "react"
import { PaperPlaneRightIcon } from "@phosphor-icons/react"

import { SectionRule } from "@/components/section-rule"
import { OttoMark } from "@/views/briefing"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { api, subscribe } from "@/lib/api"
import type { ChatMessage } from "@/lib/types"
import { cn } from "@/lib/utils"

/* The Study (PRD F5): correspondence, not chat. You leave Otto a note; the
 * reply arrives in tens of seconds, streamed. One resumed thread per day. */

export function StudyView() {
  const [history, setHistory] = React.useState<ChatMessage[]>([])
  const [draft, setDraft] = React.useState("")
  const [waiting, setWaiting] = React.useState(false)
  // The reply as it accumulates token-by-token over SSE, before the final
  // message lands in history (PRD F5 / Story 24: "streamed token-by-token … so
  // it feels alive once it starts").
  const [streaming, setStreaming] = React.useState("")
  const bottomRef = React.useRef<HTMLDivElement>(null)

  const load = React.useCallback(async () => {
    try {
      const h = await api.chatHistory()
      setHistory(h)
      setWaiting((w) => (h.some((m) => m.role === "otto") ? false : w))
      // Once the composed reply has landed in history, retire the live buffer.
      setStreaming((s) => (h.some((m) => m.role === "otto") ? "" : s))
    } catch {
      /* offline */
    }
  }, [])

  React.useEffect(() => {
    // Async fetch; setState happens after the await, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
    // Accumulate the streamed reply from SSE as tokens arrive — the reply grows
    // visibly. We still poll as a graceful fallback so the final, action-bearing
    // message lands even if the stream is missed (e.g. degraded engine).
    const unsub = subscribe((event, data) => {
      if (event === "chat-token") {
        const delta = (data as { delta?: string })?.delta ?? ""
        if (delta) {
          setWaiting(false)
          setStreaming((s) => s + delta)
        }
      }
    })
    const t = setInterval(load, 1500)
    return () => {
      unsub()
      clearInterval(t)
    }
  }, [load])

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [history, streaming])

  async function send() {
    if (!draft.trim()) return
    const msg = draft
    setDraft("")
    setWaiting(true)
    setStreaming("")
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
        {streaming && (
          <div className="flex gap-3">
            <OttoMark className="size-8 text-base" />
            <div className="max-w-[80%] rounded-lg border bg-card px-4 py-2.5 text-sm leading-relaxed italic">
              {streaming}
              <span className="ml-0.5 inline-block animate-pulse not-italic">▍</span>
            </div>
          </div>
        )}
        {waiting && !streaming && (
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
