import { AnimatePresence, motion } from "motion/react"

import { CommandMenu } from "@/components/command-menu"
import { JobTray } from "@/components/job-tray"
import { Masthead } from "@/components/masthead"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { OttoProvider, useOtto } from "@/lib/store"
import { BriefingView } from "@/views/briefing"
import { CaptureView } from "@/views/capture"
import { DeskView } from "@/views/desk"
import { DossierView } from "@/views/dossier"
import { FocusView } from "@/views/focus"
import { LedgerView } from "@/views/ledger"
import { StudyView } from "@/views/study"

function Shell() {
  const { state } = useOtto()

  return (
    <div className="min-h-svh">
      <Masthead />
      <main className="mx-auto max-w-3xl px-6 py-10 pb-24">
        <AnimatePresence mode="wait">
          <motion.div
            key={state.view}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
          >
            {state.view === "briefing" && <BriefingView />}
            {state.view === "capture" && <CaptureView />}
            {state.view === "desk" && <DeskView />}
            {state.view === "study" && <StudyView />}
            {state.view === "dossier" && <DossierView />}
            {state.view === "focus" && <FocusView />}
            {state.view === "ledger" && <LedgerView />}
          </motion.div>
        </AnimatePresence>
      </main>
      <footer className="border-t py-6 text-center text-[10px] tracking-[0.3em] text-muted-foreground uppercase">
        Otto · est. today · discreet since breakfast
      </footer>
      <CommandMenu />
      <JobTray />
      <Toaster position="bottom-center" />
    </div>
  )
}

export function App() {
  return (
    <OttoProvider>
      <TooltipProvider>
        <Shell />
      </TooltipProvider>
    </OttoProvider>
  )
}

export default App
