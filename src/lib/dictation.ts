import * as React from "react"

/* Web Speech API dictation into the capture pipeline (PRD F6 / P6).
 * Degrades to { supported: false } when the browser lacks SpeechRecognition. */

interface SpeechRecognitionLike {
  continuous: boolean
  interimResults: boolean
  lang: string
  start: () => void
  stop: () => void
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onend: (() => void) | null
}

function getRecognition(): SpeechRecognitionLike | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike
    webkitSpeechRecognition?: new () => SpeechRecognitionLike
  }
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition
  return Ctor ? new Ctor() : null
}

export function useDictation(onText: (text: string) => void) {
  const [listening, setListening] = React.useState(false)
  const recRef = React.useRef<SpeechRecognitionLike | null>(null)
  const supported = React.useMemo(() => Boolean(getRecognition()), [])

  const toggle = React.useCallback(() => {
    if (listening) {
      recRef.current?.stop()
      return
    }
    const rec = getRecognition()
    if (!rec) return
    rec.lang = "en-US"
    rec.interimResults = false
    rec.continuous = false
    rec.onresult = (e) => {
      const last = e.results[e.results.length - 1]
      const transcript = last?.[0]?.transcript ?? ""
      if (transcript) onText(transcript.trim())
    }
    rec.onend = () => setListening(false)
    recRef.current = rec
    rec.start()
    setListening(true)
  }, [listening, onText])

  return { supported, listening, toggle }
}
