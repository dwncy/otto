import type { Energy, ParsedTask, Task } from "./types"

/* Thin client for the Express + Codex SDK proxy (server/index.mjs).      */
/* Every call returns null on failure so callers can fall back to the     */
/* local heuristics in otto.ts — Otto degrades gracefully when the real   */
/* brain is offline.                                                      */

const TIMEOUT_MS = 120_000

async function post<T>(path: string, body: unknown): Promise<T | null> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  }
}

interface RemoteParsedTask extends Omit<ParsedTask, "due"> {
  due: string | null
}

export async function parseRemote(text: string): Promise<ParsedTask[] | null> {
  const out = await post<{ tasks: RemoteParsedTask[] }>("/api/parse", { text })
  if (!out?.tasks) return null
  return out.tasks.map((t) => ({
    title: t.title,
    kind: t.kind,
    energy: t.energy,
    minutes: Math.max(1, Math.round(t.minutes)),
    due: t.due ?? undefined,
  }))
}

export interface RemoteNextAction {
  taskId: string | null
  pitch: string
  reasons: string[]
}

export async function nextActionRemote(
  tasks: Task[],
  energy: Energy
): Promise<RemoteNextAction | null> {
  const candidates = tasks
    .filter((t) => t.status === "today" || t.status === "inbox")
    .map(({ id, title, kind, energy: e, minutes, due, status }) => ({
      id,
      title,
      kind,
      energy: e,
      minutes,
      due: due ?? null,
      status,
    }))
  return post<RemoteNextAction>("/api/next-action", {
    tasks: candidates,
    energy,
  })
}

export async function shrinkRemote(task: Task): Promise<string | null> {
  const out = await post<{ tip: string }>("/api/shrink", {
    task: {
      title: task.title,
      kind: task.kind,
      minutes: task.minutes,
      due: task.due ?? null,
    },
  })
  return out?.tip ?? null
}
