import * as React from "react"
import {
  ArrowsClockwiseIcon,
  ClipboardIcon,
  FileTextIcon,
  TrashIcon,
  WarningIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

import { SectionRule } from "@/components/section-rule"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { api } from "@/lib/api"
import { useOtto } from "@/lib/store"
import type { Artifact } from "@/lib/types"

export function DeskView() {
  const { state } = useOtto()
  const live = state.artifacts.filter((a) => a.status === "delivered" || a.status === "failed")
  const handled = state.artifacts.filter((a) => a.status === "approved" || a.status === "binned")

  return (
    <div className="space-y-10">
      <div>
        <p className="font-heading text-lg leading-relaxed italic sm:text-xl">
          The Desk. Finished work, each with a margin note of what I assumed and what I'd flag. Approve it, send it back for a revision, or bin it.
        </p>
      </div>

      <section>
        <SectionRule label={`On the Desk — ${live.length}`} />
        {live.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground italic">
            Nothing on the Desk yet. Hand me a task from Capture and I'll get to work.
          </p>
        ) : (
          <div className="space-y-5 pt-4">
            {live.map((a) => (
              <ArtifactCard key={a.id} artifact={a} />
            ))}
          </div>
        )}
      </section>

      {handled.length > 0 && (
        <section>
          <SectionRule label={`Filed & binned — ${handled.length}`} />
          <ul className="pt-2">
            {handled.map((a) => (
              <li key={a.id} className="flex items-center gap-2 border-b border-border/50 py-2 text-sm text-muted-foreground last:border-0">
                <FileTextIcon className="size-4" />
                <span className="min-w-0 flex-1 truncate">{a.title}</span>
                <span className="text-[10px] tracking-widest uppercase">{a.status}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function ArtifactCard({ artifact }: { artifact: Artifact }) {
  const { refresh } = useOtto()
  const [full, setFull] = React.useState<Artifact | null>(null)
  const [revising, setRevising] = React.useState(false)
  const [instruction, setInstruction] = React.useState("")
  const failed = artifact.status === "failed"

  React.useEffect(() => {
    api.artifact(artifact.id).then(setFull).catch(() => {})
  }, [artifact.id])

  async function copyOut() {
    if (full?.content) await navigator.clipboard.writeText(full.content)
    await api.approveArtifact(artifact.id)
    toast("Copied and filed. The rest is your signature.")
    refresh()
  }

  async function bin() {
    await api.binArtifact(artifact.id)
    toast("Binned. No hard feelings.")
    refresh()
  }

  async function revise() {
    if (!instruction.trim()) return
    await api.reviseArtifact(artifact.id, instruction)
    setRevising(false)
    setInstruction("")
    toast("Back to the study.", { description: "Same thread — I'll keep the context." })
  }

  return (
    <Card className={failed ? "border-destructive/40" : "border-primary/30"}>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-2">
          {failed ? (
            <WarningIcon weight="fill" className="size-4 text-destructive" />
          ) : (
            <FileTextIcon weight="duotone" className="size-4 text-primary" />
          )}
          <h3 className="font-heading flex-1 text-xl leading-snug text-balance">{artifact.title}</h3>
        </div>

        <pre className="max-h-72 overflow-auto rounded-md bg-muted/40 p-3 font-serif text-sm whitespace-pre-wrap">
          {full?.content ?? "Loading…"}
        </pre>

        {artifact.marginNote && (
          <blockquote className="border-l-2 border-primary/50 bg-primary/5 px-3 py-2 text-sm italic">
            <span className="text-[10px] tracking-widest text-muted-foreground uppercase">Margin note</span>
            <p className="mt-1">{artifact.marginNote}</p>
          </blockquote>
        )}

        {revising ? (
          <div className="flex gap-2">
            <Input
              autoFocus
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && revise()}
              placeholder="One line: e.g. 'warmer tone, mention Q3'"
            />
            <Button onClick={revise}>Send back</Button>
            <Button variant="ghost" onClick={() => setRevising(false)}>Cancel</Button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2 pt-1">
            {!failed && (
              <Button onClick={copyOut}>
                <ClipboardIcon />
                Approve — copy out
              </Button>
            )}
            <Button variant="outline" onClick={() => setRevising(true)}>
              <ArrowsClockwiseIcon />
              Revise
            </Button>
            <Button variant="ghost" onClick={bin}>
              <TrashIcon />
              Bin it
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
