import confetti from "canvas-confetti"

/** A restrained, editorial confetti burst — paper scraps, not a rave. */
export function celebrate() {
  const colors = ["#3b82a0", "#9db4c0", "#1f2933", "#e8edf0"]
  confetti({
    particleCount: 60,
    spread: 70,
    startVelocity: 28,
    gravity: 1.1,
    ticks: 160,
    scalar: 0.9,
    colors,
    origin: { y: 0.7 },
    disableForReducedMotion: true,
  })
}

export function bigCelebrate() {
  const end = Date.now() + 600
  const colors = ["#3b82a0", "#9db4c0", "#1f2933", "#e8edf0"]
  ;(function frame() {
    confetti({
      particleCount: 4,
      angle: 60,
      spread: 55,
      origin: { x: 0 },
      colors,
      disableForReducedMotion: true,
    })
    confetti({
      particleCount: 4,
      angle: 120,
      spread: 55,
      origin: { x: 1 },
      colors,
      disableForReducedMotion: true,
    })
    if (Date.now() < end) requestAnimationFrame(frame)
  })()
}
