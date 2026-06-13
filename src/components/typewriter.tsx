import * as React from "react"

import { cn } from "@/lib/utils"

/** Reveals text word by word, like someone composed and dictated it. */
export function Typewriter({
  text,
  className,
  speed = 38,
}: {
  text: string
  className?: string
  speed?: number
}) {
  const words = React.useMemo(() => text.split(" "), [text])
  const [shown, setShown] = React.useState<{ text: string; count: number }>({
    text,
    count: 0,
  })

  // Render-phase reset when the text prop changes (React-sanctioned pattern).
  if (shown.text !== text) {
    setShown({ text, count: 0 })
  }

  React.useEffect(() => {
    const interval = setInterval(() => {
      setShown((s) =>
        s.count >= words.length ? s : { ...s, count: s.count + 1 }
      )
    }, speed)
    return () => clearInterval(interval)
  }, [words, speed])

  const count = shown.text === text ? shown.count : 0

  return (
    <span className={cn(className)} aria-label={text}>
      {words.slice(0, count).join(" ")}
      {count < words.length && (
        <span className="ml-0.5 inline-block h-[1em] w-[2px] translate-y-[0.15em] animate-pulse bg-primary" />
      )}
    </span>
  )
}
