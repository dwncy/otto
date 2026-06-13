# Otto — Your Chief of Staff

Otto v1 was a polite list. **Otto v2 is staff.** You capture, approve, and do
the one thing only a human can do; Otto drafts the email, decomposes the scary
project, plans the day around your calendar, remembers that your "30 minutes"
is really 90, briefs you out loud over coffee, and is reachable from the chat
box or Telegram whenever a thought strikes.

Built with Vite, React 19, Tailwind v4, shadcn/ui (Noto Serif editorial
identity) on the front; Express + SQLite on the back; the OpenAI **Codex SDK**
as the brain — behind a single faked-at-the-boundary runner interface.

> "You needn't watch me work. Leave it with me — it will be on your desk within
> the hour, and I shall note in the margin why I did it that way." — Otto

## The defining constraint

The Codex runtime takes **30–45 seconds per turn** and needs local Codex CLI
auth (no API keys, ever). So v2 makes **async the personality**: no UI
interaction blocks on a Codex call. You hand Otto things; he withdraws to the
study; finished work appears on the Desk. The job tray shows what he's working
on right now.

## Architecture (v2)

The source of truth moved **server-side into a single SQLite file**. The
Express server (`server/`) owns tasks, plans, artifacts, jobs, dossier entries,
the calendar, and an audit ledger. The web app is a client that subscribes over
SSE.

### The deep modules (`server/lib/`)

| Module | Responsibility |
| --- | --- |
| `db.mjs` | SQLite schema + connection (better-sqlite3). |
| `runner.mjs` | **The JobRunner seam.** `CodexRunner` (real SDK) and `FakeRunner` (deterministic, Codex-free) share one contract. The fake runner is used in tests **and** as the graceful-degradation fallback engine. |
| `queue.mjs` | **Everything is a Job.** Persistent state machine `queued → running → delivered → approved/binned/failed` with retry/backoff, restart recovery, idempotent delivery, and event emission for SSE. |
| `handlers.mjs` | Per-job-type prompt templates + delivery side-effects (materialize tasks, write artifacts, store plans/observations/briefings, execute chat tools). |
| `schema-gate.mjs` | The single validation/repair gate all Codex JSON passes through. Golden-file tested. |
| `planner.mjs` | Pure plan assembly, scheduling, post-validation (no overlaps / no scheduling over events), and "replan from now". |
| `dossier-math.mjs` | Pure statistics: estimate-inflation factors, recurrence detection, flake detection, context-block budgeting. |
| `tools.mjs` | The Study's tool-contract executor against SQLite, with an audit ledger row per action. |
| `ics.mjs` | Dependency-free ICS/VEVENT parser + feed sync. |
| `telegram.mjs` | Long-polling bot (gates cleanly when no token). |
| `tts.mjs` | Local TTS render (macOS `say` → Piper → silent-WAV stub). |
| `scheduler.mjs` | Night-tier jobs (~6am plan, nightly reflection), 15-min calendar polling, and a catch-up window for missed jobs on wake. |
| `sse.mjs` | One Server-Sent Events channel. |
| `app.mjs` | Wires it all into an Express app (the testable factory). |

### Codex usage tiers

- **Interactive** (chat, parse, pick): resumed daily thread, low effort, streamed.
- **Work** (delegations): fresh thread, `workspace-write` sandbox confined to `OttoDesk`.
- **Night** (reflection, plan, briefing): scheduled, medium effort.

## The surfaces (product vocabulary)

- **The Briefing** — energy check-in, the Day Plan (centerpiece), "The One
  Thing", and the Morning Post player.
- **Capture** — instant brain dump (async parse), inbox triage, "Hand to Otto".
- **The Desk** — delegated artifacts with Otto's margin note. Approve (copy
  out / file) · Revise (one line, same thread) · Bin. Failed jobs land here
  with an honest note. Otto can never send — structurally drafts only.
- **The Study** — correspondence-framed chat; Otto replies and *acts* through
  the tool contract; one resumed thread per day.
- **The Dossier** — what Otto believes about you. Proposed observations need a
  one-tap nod; confirmed entries inject into plan/pick/delegation prompts.
- **The Ledger** — the week in review.

## Run it

Two processes — the Vite app and the Express server:

```bash
npm install
npm run server   # Express + SQLite on :8787
npm run dev      # Vite on :5173 (proxies /api → :8787)
```

The server boots with the **real Codex runtime when reachable** and falls back
to the **fallback engine** automatically when it isn't (no CLI auth → e.g. CI).
The masthead shows the active engine (green = codex, amber = fallback). Force
the fallback explicitly with `OTTO_ENGINE=fallback npm run server`.

For the full experience install and authenticate the
[Codex CLI](https://developers.openai.com/codex) (`codex login`).

### Configuration (all optional, all key-free)

| Env var | Purpose |
| --- | --- |
| `OTTO_ENGINE=fallback` | Force the fallback engine (skip the Codex probe). |
| `OTTO_DB` | SQLite path (default `./data/otto.db`). |
| `OTTO_DESK` | Artifact workspace dir (default `./OttoDesk`). |
| `OTTO_FAKE_LATENCY_MS` | Simulate Codex pace for the fallback runner. |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | Enable the Telegram bot. |
| `PIPER_BIN` | Path to a Piper binary for TTS. |

### One-time migration

The client posts its old v1 `localStorage` tasks to `POST /api/migrate` on first
load (once), importing existing state into SQLite.

## Tests

Vitest, exercising public interfaces with Codex **faked at the SDK boundary**.
No test asserts on prompt strings or internal shapes; the live-Codex
integration path is kept out of the default suite.

```bash
npm test            # vitest run — 60 tests
npm run test:watch  # watch mode
```

| Suite | Covers |
| --- | --- |
| `test/queue.test.mjs` | The job queue (highest value): transitions, persistence across restart, retry/backoff, idempotent delivery, SSE emission. |
| `test/planner.test.mjs` | Pure assembly, scheduling, post-validation, replan. |
| `test/tools.test.mjs` | Tool-contract executor against seeded SQLite; rejects malformed/out-of-bounds intents; verifies ledger rows. |
| `test/schema-gate.test.mjs` | Golden-file validation/repair (incl. recorded malformed outputs in `test/golden/`). |
| `test/dossier-math.test.mjs` | Property-style estimate-inflation & recurrence statistics. |
| `test/integration.test.mjs` | The phase "demos that prove it" against the fallback engine: brain dump → job → tasks materialize; Desk delegation; Day Plan; Study chat. |

## Sandbox stubs & honest gaps

This repo is developed where **no real Codex auth, no macOS `say`, and no real
Telegram** exist, so those paths are built for real and tested in their degraded
forms:

- **Codex** → the `FakeRunner` produces structurally valid output from the v1
  heuristics; every feature surface functions against it.
- **TTS** → with no `say`/Piper, `tts.mjs` writes a valid (silent) WAV so the
  player is real; swap in a binary and it renders speech.
- **Telegram** → no token ⇒ the integration is a clean no-op.
- **MCP servers** → declared in Codex config and exposed only to work-tier
  jobs; not exercised here (no Codex).

## Keyboard

- `⌘K` — Otto's bell (command palette)
- `D` — toggle dark mode
- `⌘↵` — submit a brain dump
