# Speed budgets (Lines, Inbox, app shell)

What "fast" means, per interaction. The budget is for the **p75**. The
catalog with the same numbers is `lib/speed/catalog.ts`, and production
numbers against it are public at status.zerosoft.ai (Speed section, see
`docs/status.md`).

## Server (request in to response out)

| Interaction | Metric | p75 budget |
| --- | --- | --- |
| Lines: chat list (first page, tabs, folders, search, the 5 s poll) | `lines.list` | 300 ms |
| Lines: open a chat (`[id]` page, RSC) | `lines.open` | 200 ms |
| Lines: open chat poll (messages + presence) | `lines.poll` | 150 ms |
| Lines: send (includes the WhatsApp gateway) | `lines.send` | 800 ms |
| Lines: folders and counters | `lines.folders` | 200 ms |
| Inbox: list | `inbox.list` | 300 ms |
| Inbox: open a chat (without If-None-Match) | `inbox.open` | 200 ms |
| Inbox: accounts, folders, counters | `inbox.state` | 200 ms |
| Inbox: send | `inbox.send` | 800 ms |

A poll that nothing changed answers 304 and should cost one or two DB round
trips.

## Browser (what the person sees), phone / computer

| Interaction | Metric | Computer | Phone |
| --- | --- | --- | --- |
| List visible on first load (from navigation start) | `*.rum.list` | 1.5 s | 2.5 s |
| Tap a chat to chat painted | `*.rum.open` | 300 ms | 500 ms |
| Enter to bubble on screen (optimistic) | `*.rum.send` | 100 ms | 150 ms |
| Slowest interaction of the visit (INP-like) | `*.rum.inp` | 200 ms | 300 ms |
| App page first byte | `shell.rum.ttfb` | 600 ms | 900 ms |
| App page first contentful paint | `shell.rum.fcp` | 1.2 s | 2 s |

Perceived targets inside a warm session: switching chats under 100 ms when
the chat was open before (cached copy first, then refresh), list visible under
300 ms when coming back to it.

## Rules that keep it fast

- Each DB query is a network round trip to Turso. Count **sequential waves**,
  not queries: what doesn't depend on each other goes in one `Promise.all`.
  Hot routes have wave bounds in unit tests (`tests/unit/inbox-open-speed.test.ts`).
- Every query on a hot path uses an index that starts with its most selective
  column (EXPLAIN QUERY PLAN; the same tests reject plans that walk all of an
  owner's rows).
- Polls send `If-None-Match` and the server answers 304 without building the
  body when the version didn't change.
- No per-request writes (Turso bills rows written). Measurements are
  aggregated in memory and written at most every 15 minutes (`lib/speed/`).
- Every change applies to both Lines and Inbox.

## Measuring locally

- Server, Lines: `npx tsx scripts/seed.ts && npx tsx scripts/seed-lines-load.ts`,
  then `DB_FAKE_LATENCY_MS=20 npx tsx scripts/lines-perf-server.ts --runs 7`
  (p50, p95 and the equivalent sequential round trips per interaction).
- Server, Inbox: `tests/unit/inbox-open-speed.test.ts` (`waves()` with a fixed
  40 ms per round trip).
- Browser: `tests/e2e/perf-smoke.spec.ts` (phone and computer profiles, generous
  thresholds so it does not flake), run with `E2E_DEV=1` through
  `~/.zerosoft-watcher/heavy.sh` on the shared Mac.
- Bundle: the CI `build` job prints First Load JS per route.

## Baseline (2026-12-15)

`scripts/lines-perf-server.ts`, 20 ms per round trip, 600 chats / 20k messages,
p50: list first page 78 ms (4 trips), poll 78 ms, folder 127 ms (6), search
100 ms (5), open chat 94 ms (5), long chat 111 ms (6), messages poll 114 ms
(sequential in the script; the route does 3 waves), send 165 ms (8).

CI build, First Load JS: `/app/lines/inbox/[id]` 388 kB (page 30.7 kB),
`/app/inbox` 413 kB (page 93.3 kB), `/app/lines` 113 kB.
