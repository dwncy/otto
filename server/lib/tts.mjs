/**
 * Local TTS (PRD F6 / P6). Renders the briefing script to an audio file with
 * zero keys / zero cloud:
 *   1. macOS `say` (premium voice) -> AIFF, if available.
 *   2. Piper, if a binary is configured.
 *   3. A stub that writes a tiny placeholder WAV so the player still works and
 *      the path degrades gracefully when no TTS binary exists.
 *
 * In this Linux sandbox there is no `say`/Piper, so the stub path is what runs;
 * the audio file is produced and served so the in-masthead player is real.
 */

import { spawnSync } from "node:child_process"
import { writeFileSync, mkdirSync, existsSync } from "node:fs"
import { join, dirname } from "node:path"

function which(bin) {
  const r = spawnSync("which", [bin])
  return r.status === 0
}

/** Minimal valid WAV header + silence — a real file the <audio> element loads. */
function silenceWav(seconds = 1, sampleRate = 8000) {
  const numSamples = seconds * sampleRate
  const dataSize = numSamples * 2
  const buf = Buffer.alloc(44 + dataSize)
  buf.write("RIFF", 0)
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write("WAVE", 8)
  buf.write("fmt ", 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write("data", 36)
  buf.writeUInt32LE(dataSize, 40)
  return buf
}

/**
 * Render `script` to an audio file at `outPath`. Returns { path, engine }.
 */
export function renderTTS(script, outPath) {
  mkdirSync(dirname(outPath), { recursive: true })

  if (which("say")) {
    const aiff = outPath.replace(/\.\w+$/, ".aiff")
    const r = spawnSync("say", ["-o", aiff, script])
    if (r.status === 0 && existsSync(aiff)) return { path: aiff, engine: "macos-say" }
  }

  if (process.env.PIPER_BIN && which(process.env.PIPER_BIN)) {
    const r = spawnSync(process.env.PIPER_BIN, ["--output_file", outPath], { input: script })
    if (r.status === 0 && existsSync(outPath)) return { path: outPath, engine: "piper" }
  }

  // Stub: graceful degradation. A real (silent) WAV so the player still works.
  // Duration scales with script length so the UI shows a plausible runtime.
  const seconds = Math.max(1, Math.min(90, Math.round(script.length / 15)))
  writeFileSync(outPath, silenceWav(seconds))
  return { path: outPath, engine: "stub" }
}
