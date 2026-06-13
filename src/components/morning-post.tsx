import * as React from "react"
import { PlayIcon, PauseIcon, SpeakerHighIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { api } from "@/lib/api"

/* The Morning Post (PRD F6): a spoken 60-90s briefing in Otto's voice, rendered
 * by local TTS and played from the masthead. In this sandbox the TTS binary is
 * absent, so the server returns a graceful stub audio file — the player is real
 * and the script text is always shown. */

export function MorningPost() {
  const [script, setScript] = React.useState<string | null>(null)
  const [playing, setPlaying] = React.useState(false)
  const audioRef = React.useRef<HTMLAudioElement | null>(null)

  const load = React.useCallback(async () => {
    try {
      const b = await api.briefing()
      setScript(b.script)
    } catch {
      /* offline */
    }
  }, [])

  React.useEffect(() => {
    // Async fetch; setState happens after the await, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  async function generate() {
    await api.buildBriefing()
    toast("Writing the Morning Post…", { description: "Sixty seconds of orientation, coming up." })
    setTimeout(load, 1500)
  }

  function togglePlay() {
    if (!audioRef.current) {
      audioRef.current = new Audio(api.briefingAudioUrl())
      audioRef.current.onended = () => setPlaying(false)
    }
    if (playing) {
      audioRef.current.pause()
      setPlaying(false)
    } else {
      audioRef.current.play().catch(() => toast("Audio unavailable in this environment."))
      setPlaying(true)
    }
  }

  if (!script) {
    return (
      <button
        onClick={generate}
        className="flex w-full items-center gap-3 rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground transition-colors hover:bg-muted/40"
      >
        <SpeakerHighIcon weight="duotone" className="size-5" />
        <span className="flex-1 text-left italic">Press to have Otto narrate today's briefing.</span>
        <span className="text-xs tracking-widest uppercase">Generate →</span>
      </button>
    )
  }

  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex items-center gap-3">
        <Button size="icon" onClick={togglePlay} title="Play the Morning Post">
          {playing ? <PauseIcon weight="fill" /> : <PlayIcon weight="fill" />}
        </Button>
        <div className="flex-1">
          <p className="text-[10px] tracking-[0.3em] text-muted-foreground uppercase">The Morning Post</p>
          <p className="text-sm italic">Otto's spoken briefing — press play.</p>
        </div>
      </div>
      <p className="mt-3 border-t pt-3 text-sm leading-relaxed text-muted-foreground italic">{script}</p>
    </div>
  )
}
