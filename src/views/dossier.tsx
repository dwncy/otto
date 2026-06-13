import * as React from "react"
import { CheckIcon, PencilSimpleIcon, XIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { SectionRule } from "@/components/section-rule"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { api } from "@/lib/api"
import { useOtto } from "@/lib/store"
import type { DossierEntry } from "@/lib/types"

/* The Dossier (PRD F3): what Otto believes about you — a user-visible,
 * editable document. Proposed observations need one-tap confirmation. */

export function DossierView() {
  const { state, refresh } = useOtto()
  const proposed = state.dossier.filter((d) => d.status === "proposed")
  const confirmed = state.dossier.filter((d) => d.status === "confirmed")

  async function reflect() {
    await api.reflect()
    toast("Reading the week's ledger…", { description: "Observations will appear here for your confirmation." })
  }

  return (
    <div className="space-y-10">
      <div className="flex items-start justify-between gap-4">
        <p className="font-heading text-lg leading-relaxed italic sm:text-xl">
          The Dossier. Everything I believe about how you work — and nothing you can't see or correct. I propose; you confirm.
        </p>
        <Button variant="outline" onClick={reflect}>
          Reflect now
        </Button>
      </div>

      <section>
        <SectionRule label={`Awaiting your nod — ${proposed.length}`} />
        {proposed.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground italic">
            Nothing to confirm. I learn from the ledger nightly — give it a week of history.
          </p>
        ) : (
          <ul className="space-y-3 pt-4">
            {proposed.map((e) => (
              <ProposedRow key={e.id} entry={e} onChange={refresh} />
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionRule label={`On the record — ${confirmed.length}`} />
        {confirmed.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground italic">
            The record is blank. Confirmed observations feed into every plan and pick.
          </p>
        ) : (
          <ul className="space-y-2 pt-4">
            {confirmed.map((e) => (
              <ConfirmedRow key={e.id} entry={e} onChange={refresh} />
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function ProposedRow({ entry, onChange }: { entry: DossierEntry; onChange: () => void }) {
  return (
    <li className="flex items-start gap-3 rounded-md border bg-card p-3">
      <Badge variant="secondary" className="mt-0.5 font-normal capitalize">{entry.kind}</Badge>
      <p className="flex-1 text-sm italic">{entry.observation}</p>
      <div className="flex shrink-0 gap-1">
        <Button size="icon-sm" onClick={async () => { await api.confirmObs(entry.id); toast("Noted. It's on the record."); onChange() }} title="Confirm">
          <CheckIcon />
        </Button>
        <Button size="icon-sm" variant="ghost" onClick={async () => { await api.dismissObs(entry.id); onChange() }} title="Dismiss">
          <XIcon />
        </Button>
      </div>
    </li>
  )
}

function ConfirmedRow({ entry, onChange }: { entry: DossierEntry; onChange: () => void }) {
  const [editing, setEditing] = React.useState(false)
  const [text, setText] = React.useState(entry.observation)

  async function save() {
    await api.editObs(entry.id, text)
    setEditing(false)
    onChange()
  }

  return (
    <li className="group flex items-center gap-3 border-b border-border/50 py-2 text-sm last:border-0">
      <span className="size-1.5 rounded-full bg-primary" />
      {editing ? (
        <>
          <Input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} className="flex-1" autoFocus />
          <Button size="sm" onClick={save}>Save</Button>
        </>
      ) : (
        <>
          <span className="flex-1">{entry.observation}</span>
          <Button size="icon-sm" variant="ghost" className="opacity-0 group-hover:opacity-100" onClick={() => setEditing(true)}>
            <PencilSimpleIcon />
          </Button>
          <Button size="icon-sm" variant="ghost" className="opacity-0 group-hover:opacity-100" onClick={async () => { await api.dismissObs(entry.id); onChange() }}>
            <XIcon />
          </Button>
        </>
      )}
    </li>
  )
}
