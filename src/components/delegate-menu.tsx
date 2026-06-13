import * as React from "react"
import { toast } from "sonner"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { api } from "@/lib/api"
import { DELEGATION_LABEL, type DelegationType } from "@/lib/types"

const TYPES: DelegationType[] = ["draft", "research", "outline", "decompose", "brief"]

export function DelegateMenu({
  taskId,
  children,
}: {
  taskId: string
  children: React.ReactNode
}) {
  async function hand(type: DelegationType) {
    await api.delegate(taskId, type)
    toast("Off to the study.", {
      description: "I'll leave the finished work on the Desk — with a margin note.",
    })
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>Hand to Otto</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {TYPES.map((t) => (
          <DropdownMenuItem key={t} onSelect={() => hand(t)}>
            {DELEGATION_LABEL[t]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
