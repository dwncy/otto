import * as React from "react"
import {
  BookOpenIcon,
  BriefcaseIcon,
  ChatTeardropTextIcon,
  CrosshairIcon,
  MoonIcon,
  NewspaperIcon,
  NotebookIcon,
  PencilLineIcon,
  SparkleIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { useTheme } from "@/components/theme-provider"
import { api } from "@/lib/api"
import { useOtto, type View } from "@/lib/store"

export function CommandMenu() {
  const [open, setOpen] = React.useState(false)
  const { state, setView } = useOtto()
  const { theme, setTheme } = useTheme()

  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    document.addEventListener("keydown", down)
    return () => document.removeEventListener("keydown", down)
  }, [])

  function go(view: View) {
    setView(view)
    setOpen(false)
  }

  async function ottoChooses() {
    setOpen(false)
    setView("focus")
    await api.pick(state.energy)
    toast("Otto is choosing…", { description: "His pick will arrive in the Focus room." })
  }

  return (
    <CommandDialog open={open} onOpenChange={setOpen} title="Otto's bell">
      <Command>
        <CommandInput placeholder="Ring for Otto…" />
        <CommandList>
          <CommandEmpty>Nothing by that name in the house.</CommandEmpty>
          <CommandGroup heading="Ask Otto">
            <CommandItem onSelect={ottoChooses}>
              <SparkleIcon weight="duotone" />
              What should I do right now?
            </CommandItem>
            <CommandItem onSelect={() => go("capture")}>
              <PencilLineIcon />
              Brain dump something
            </CommandItem>
            <CommandItem onSelect={() => go("study")}>
              <ChatTeardropTextIcon />
              Leave a note in the Study
            </CommandItem>
          </CommandGroup>
          <CommandGroup heading="Sections">
            <CommandItem onSelect={() => go("briefing")}>
              <NewspaperIcon />
              The Briefing
            </CommandItem>
            <CommandItem onSelect={() => go("desk")}>
              <BriefcaseIcon />
              The Desk
            </CommandItem>
            <CommandItem onSelect={() => go("dossier")}>
              <NotebookIcon />
              The Dossier
            </CommandItem>
            <CommandItem onSelect={() => go("focus")}>
              <CrosshairIcon />
              Focus room
            </CommandItem>
            <CommandItem onSelect={() => go("ledger")}>
              <BookOpenIcon />
              The Ledger
            </CommandItem>
          </CommandGroup>
          <CommandGroup heading="The house">
            <CommandItem
              onSelect={() => {
                setTheme(theme === "dark" ? "light" : "dark")
                setOpen(false)
              }}
            >
              <MoonIcon />
              Toggle the lights
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
