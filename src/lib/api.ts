import type {
  Artifact,
  ChatMessage,
  DelegationType,
  DossierEntry,
  Energy,
  Job,
  Plan,
  Task,
  CalendarEvent,
} from "./types"

/* The v2 client. The server (Express + SQLite) is the source of truth; this is
 * a thin fetch wrapper. Every Codex-backed action creates a Job and the result
 * streams back over SSE — the UI never awaits a Codex call. */

export interface AppState {
  tasks: Task[]
  jobs: Job[]
  artifacts: Artifact[]
  plan: Plan | null
  dossier: DossierEntry[]
  events: CalendarEvent[]
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}`)
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

export const api = {
  health: () => req<{ ok: boolean; engine: string; available: boolean }>("GET", "/api/health"),
  state: () => req<AppState>("GET", "/api/state"),

  // tasks
  createTask: (t: Partial<Task>) => req<Task>("POST", "/api/tasks", t),
  updateTask: (id: string, patch: Partial<Task>) => req<Task>("PATCH", `/api/tasks/${id}`, patch),
  deleteTask: (id: string) => req<{ ok: boolean }>("DELETE", `/api/tasks/${id}`),
  snooze: (id: string) => req("POST", `/api/tasks/${id}/snooze`),

  // jobs / engine
  parse: (text: string) => req<{ job: Job }>("POST", "/api/parse", { text }),
  pick: (energy: Energy) => req<{ job: Job }>("POST", "/api/pick", { energy }),
  jobs: () => req<Job[]>("GET", "/api/jobs"),

  // desk / delegations
  delegate: (taskId: string, delegationType: DelegationType) =>
    req<{ job: Job }>("POST", "/api/delegate", { taskId, delegationType }),
  artifacts: () => req<Artifact[]>("GET", "/api/artifacts"),
  artifact: (id: string) => req<Artifact>("GET", `/api/artifacts/${id}`),
  approveArtifact: (id: string) => req("POST", `/api/artifacts/${id}/approve`),
  binArtifact: (id: string) => req("POST", `/api/artifacts/${id}/bin`),
  reviseArtifact: (id: string, instruction: string) =>
    req<{ job: Job }>("POST", `/api/artifacts/${id}/revise`, { instruction }),

  // plan
  plan: (date?: string) => req<Plan | null>("GET", `/api/plan${date ? `?date=${date}` : ""}`),
  buildPlan: (date?: string) => req<{ job: Job }>("POST", "/api/plan", { date }),
  replan: (date?: string) => req<Plan>("POST", "/api/plan/replan", { date }),

  // calendar
  feeds: () => req<string[]>("GET", "/api/feeds"),
  addFeed: (url: string) => req<{ feeds: string[]; imported: number }>("POST", "/api/feeds", { url }),

  // dossier
  dossier: () => req<DossierEntry[]>("GET", "/api/dossier"),
  confirmObs: (id: string) => req("POST", `/api/dossier/${id}/confirm`),
  dismissObs: (id: string) => req("POST", `/api/dossier/${id}/dismiss`),
  editObs: (id: string, observation: string) => req("PATCH", `/api/dossier/${id}`, { observation }),
  reflect: () => req<{ job: Job }>("POST", "/api/reflect"),

  // study
  chat: (message: string) => req<{ job: Job }>("POST", "/api/chat", { message }),
  chatHistory: () => req<ChatMessage[]>("GET", "/api/chat"),
  ledger: (limit = 30) => req<unknown[]>("GET", `/api/ledger?limit=${limit}`),

  // morning post
  briefing: (date?: string) => req<{ date: string; script: string | null }>("GET", `/api/briefing${date ? `?date=${date}` : ""}`),
  buildBriefing: (date?: string) => req<{ job: Job }>("POST", "/api/briefing", { date }),
  briefingAudioUrl: (date?: string) => `/api/briefing/audio${date ? `?date=${date}` : ""}`,

  // migration
  migrate: (tasks: Task[]) => req<{ ok: boolean; imported: number }>("POST", "/api/migrate", { tasks }),
}

/** Subscribe to the server's SSE channel. Returns an unsubscribe fn. */
export function subscribe(onEvent: (event: string, data: unknown) => void): () => void {
  const es = new EventSource("/api/events")
  const handlers: Record<string, (e: MessageEvent) => void> = {}
  for (const name of ["job", "delivered", "tasks", "plan", "hello", "chat-token"]) {
    const h = (e: MessageEvent) => {
      try {
        onEvent(name, JSON.parse(e.data))
      } catch {
        onEvent(name, e.data)
      }
    }
    handlers[name] = h
    es.addEventListener(name, h)
  }
  return () => es.close()
}
