# Otto — Your Chief of Staff

An AI-powered executive assistant and life command center for self-employed
professionals, entrepreneurs, and ADHD brains. Otto's whole job is to answer
one question with zero friction: **"What should I do right now?"**

Built with Vite, React 19, Tailwind v4, and shadcn/ui (preset `b7CSfQxBg` —
Noto Serif, mist palette, Phosphor icons).

## The idea

Most task apps make you do the executive functioning yourself: prioritize,
estimate, schedule, decide. Otto inverts that. You dump thoughts in plain
language; Otto structures them, weighs them against your energy level, and
hands you exactly one next action — with his reasoning, in his voice.

## Sections

- **The Briefing** — Otto greets you, takes an energy check-in, and serves
  "The One Thing": a single recommended action with a pitch for why. Accept
  it, swap it, or declare it already done.
- **Capture** — A brain-dump box. Type messy, unsorted thoughts (one per
  line); Otto parses each into a structured task with a type (deep work,
  quick win, admin, errand, someday), an energy cost, a time estimate, and a
  deadline detected from phrases like "tomorrow", "by friday", or "asap!!".
  Triage each with one click: Today, Later, or discard.
- **Focus** — A 25-minute single-task room with a progress ring. The
  "I'm stuck" button asks Otto to shrink the task into a laughably small
  first step. Finishing earns confetti and a ledger entry.
- **The Ledger** — The week in review: completions, reclaimed attention,
  a 7-day chart, your streak, and Otto's observations about your patterns.

## Keyboard

- `⌘K` — Otto's bell (command palette)
- `D` — toggle dark mode
- `⌘↵` — submit a brain dump

## Run it

Two processes — the Vite app and the Express + Codex proxy:

```bash
npm install
npm run server   # Express proxy on :8787 (Codex SDK)
npm run dev      # Vite on :5173 (proxies /api to :8787)
```

Requires Node 20+ and the [Codex CLI](https://developers.openai.com/codex)
installed and authenticated (`codex login`) — the SDK drives your local
Codex agent, so there's no API key to manage in this repo.

## Where the AI lives

Otto's brain is the **OpenAI Codex SDK** (`@openai/codex-sdk`), called from
an Express proxy in `server/index.mjs`. Three endpoints, each a stateless
read-only Codex turn with a strict JSON `outputSchema`:

- `POST /api/parse` — brain dump text → structured tasks
- `POST /api/next-action` — candidate tasks + energy → one recommendation
  with Otto's pitch
- `POST /api/shrink` — a task → one tiny unsticking first step

The frontend client (`src/lib/api.ts`) calls these first; if the proxy is
down or Codex errors, it falls back to local heuristics in
`src/lib/otto.ts` so the app keeps working offline. The capture toast
tells you which engine did the work. Otto's voice lines (greetings,
celebrations, ledger observations) stay local — no model needed for
personality. State persists to `localStorage` (`src/lib/store.tsx`).
