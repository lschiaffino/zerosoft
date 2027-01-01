# AGENTS.md

Guidance for coding agents (and the people driving them) working in this
repository. Humans should read [CONTRIBUTING.md](CONTRIBUTING.md) too; this
file is the short, operational version. Follow [AI_POLICY.md](AI_POLICY.md):
the person who opens the pull request must understand and test the change.

## Stack

- Next.js 15 App Router, React 19, TypeScript (strict).
- next-intl with three locales: `en`, `es`, `pt`. Strings in
  `messages/<locale>/<app>.json`.
- libSQL through `lib/db.ts`: a local SQLite file in development, Turso in
  production. No ORM.
- Plain CSS in `styles/`, with design tokens in `styles/themes/default.css`
  (light) and `styles/themes/dark.css` (dark). No Tailwind, no CSS-in-JS.
- Vitest (`tests/unit`) and Playwright (`tests/e2e`).

## Where things are

- App pages: `app/[locale]/app/<app>/`. Note `calendar` for Cal and `links`
  for Link.
- App API routes: `app/api/<app>/`. Public API: `app/api/v1/`.
- Server logic: `lib/<app>.ts`, `lib/<app>-*.ts`, or `lib/<app>/`.
- Components: `components/<app>/`.
- App registry: `lib/products.ts`.
- Session and workspace: `lib/session.ts`, `lib/workspace.ts`, `lib/teams.ts`.
- Migrations: `lib/schema/migrations.ts`.
- Crons: `app/api/cron/minute` (every minute), `app/api/cron/tick` (hourly),
  `app/api/cron/robots` (every 5 minutes), `app/api/cron/send-render` (every
  minute), `app/api/cron/calls` (every minute: Calls scheduling, the recording
  bot and transcription), `app/api/cron/cost-report` (11:30 and 17:30 UTC:
  the daily Vercel cost email, `lib/vercel-cost-report.ts`).
- Separate services: `services/calls-bot/` (the Calls meeting bot, Docker on
  Railway; protocol in `docs/calls-bot.md`). Not part of the Next.js build.
- Enterprise code: `ee/`. Do not edit it in outside contributions.

## Setup without network

```bash
npm install
cp .env.offline.example .env.local
npm run seed
npm run dev
```

`.env.offline.example` enables `DEMO_MODE` and the `*_FAKE` flags, which swap
every external provider (AI models, Google, Microsoft, Slack, Stripe,
WhatsApp and others) for local fakes. When you add an integration with an
external service, add a fake behind a `<APP>_<THING>_FAKE` flag, use it in
`playwright.config.ts`, and list it in `.env.offline.example`.

## Checks

Run before you report a change as done:

```bash
npm run typecheck
npm run lint
npm test
npx tsx scripts/check-ee-boundary.ts
```

The full e2e suite is heavy and CI shards it. Locally, build once and run the
specs that cover your change:

```bash
npm run build
CI=1 npx playwright test tests/e2e/<area>*.spec.ts
```

Use `E2E_PORT` to avoid port clashes when several suites run at once.

Without a build (low-memory machines, maintainer agents), `E2E_DEV=1` runs the
specs against `next dev` with what `CI=1` turns on: the test-persona login
(the `zs_e2e_as` cookie) and the "coming soon" apps open to test accounts
(`lib/e2e-env.ts`). It sets `NODE_OPTIONS=--max-old-space-size=3072` on the
server and longer timeouts, since dev compiles each route on first request.
If the dev server restarts mid-run for lack of memory, raise the cap with
`E2E_DEV_HEAP_MB` (whole MB between 1024 and 16384; anything else keeps 3072,
see `tests/e2e/dev-heap.ts`). CI keeps `next start` and ignores it. On the
zerosoft Mac mini, use 5120 and wrap it in `heavy.sh`:

```bash
/Users/lautamacmini1/.zerosoft-watcher/heavy.sh sh -c 'cd <worktree> && E2E_DEV=1 E2E_DEV_HEAP_MB=5120 E2E_PORT=<port> npx playwright test tests/e2e/<spec>'
```

A few specs behave differently under `next dev`; CI is the reference.

**Flaky e2e tests.** Fix the cause first: wait for the signal the user
waits for (a response, an aria state, the element being there), never a
blind sleep or a retry. A flaky test you can't fix in your change goes to
`tests/e2e/quarantine.json` (`test` as `<file> › <title>`, `since`,
`reason`, `owner`). CI runs quarantined tests in the `e2e-quarantine` job,
which reports but doesn't block the merge. An entry expires after 21 days
(`tests/unit/e2e-quarantine.test.ts` fails): by then the cause is fixed and
the entry removed, or the test is deleted.

To change the look in a spec that walks the five looks, use
`switchLook(page, look)` from `tests/e2e/helpers/look.ts`, followed by a
`page.goto`. It leaves the app (about:blank) before the change: a page left
open reloads itself and aborts the next `goto` (`net::ERR_ABORTED`).

## Definition of done

A feature is done when a person can use it end to end, not when its tests
pass.

1. **Tried in the browser.** Build (`npm run build`), start the app, and walk
   through the flow as a user (Playwright or a real browser). If you could
   not, say so plainly in your report: a change isn't merged without that
   pass.
2. **Meets the common list for every app** (below), not only what was asked.
3. **Tests.** Unit tests in `tests/unit` for logic. If what the user sees
   changes, e2e tests in `tests/e2e`. If you add tabs, columns or events,
   update the tests that count them. Keep `tests/e2e/app-smoke.spec.ts`, which
   runs the common list across all apps, up to date.
4. **Checks pass** (above), and CI is green.

### Common list for every app

Everything a person creates (page, note, board, project, issue, contact, link,
flow, agent, robot, widget, event type):

- shows up in the app's list and, if the app has a sidebar list (like Docs or
  Board), there too, with the open one marked;
- can be found with Cmd+K;
- can be opened, renamed and deleted, and the list and sidebar update without
  a reload;
- has a clear empty state, a loading state and an error message;
- looks right in light and dark mode and at 390px wide, with no horizontal
  scroll;
- works from the keyboard: visible focus, Esc closes, Enter confirms.

The reference for the experience is the app we replace (Notion for Docs,
Linear for Track, HubSpot for CRM, and so on). If something is obvious there,
it should be here too.

## Conventions

- **i18n.** Add every new string to `en`, `es` and `pt` in the same change.
  Never hardcode user-facing text in components.
- **Data scoping.** Every query on user data is scoped to the current
  workspace from the session. Never trust an id from the request without
  checking that it belongs to that workspace.
- **Migrations.** One file per migration in `lib/schema/migration-files/`,
  named and with the id `YYYYMMDD_HHMM_short_name` (UTC, the time you write
  it), exporting `default { id, up } satisfies Migration`. Don't add to the
  numbered list in `lib/schema/migrations.ts` any more: two pull requests in
  parallel picked the same number and clashed on that list.
  `scripts/gen-fragments.mjs` builds the list. Never edit, reorder or remove a
  published migration or `lib/schema/baseline.ts`. Migrations must tolerate
  running twice and in parallel (`IF NOT EXISTS`, `addColumn`).
- **Changelog.** One file per entry in `content/changelog-entries/`, named
  `YYYY-MM-DD-HHMM-short-id.ts` (HHMM = the time in UTC when you write it),
  exporting `default { … } satisfies ChangelogEntry`. The time orders entries
  of the same day: the newest one is what the "new version" notice shows.
  Older files without a time (`YYYY-MM-DD-short-id.ts`) still work and sort
  after the timed ones of their day.
  Don't add to the list in `content/changelog.ts` any more: every pull request
  clashed there. The generated fragment lists (`content/*.generated.ts`,
  `lib/schema/*.generated.ts`) are not committed;
  `next.config.mjs`, vitest and `npm run typecheck`/`lint` build them (run
  `npm run gen:fragments` if you call `tsc` directly).
- **MCP catalog.** `lib/mcp/*.generated.ts` and `lib/mcp/routes/` are committed. When
  you add, remove or change an API route (or what its schema comes from: a shared type
  or zod schema, `lib/mcp/excludes.mjs`, `lib/mcp/hand-schemas.mjs`), run
  `NODE_OPTIONS=--max-old-space-size=6144 node scripts/mcp-catalog.mjs` and commit what
  it writes; CI regenerates it and fails if it is out of date. Without 6 GB to spare, push and run
  `node scripts/mcp-catalog-apply.mjs` after `check` fails: it applies the patch CI uploads. Every file lists one entry
  per line in a stable order (imports named after their route), so changes to different
  routes merge without conflicts. If two changes still conflict, take either side and
  regenerate.
- **Crons.** Work done from a cron claims each row first (compare-and-set) so
  two overlapping runs never do the same thing twice.
- **ee/ boundary.** Core code imports from `ee/` only through
  `ee/lib/license.ts` (`isEnterprise()`, `hasFeature()`). Every file in `ee/`
  carries the `SPDX-License-Identifier: LicenseRef-Zerosoft-EE` header.
- **Design.** Reuse existing components and tokens. No pill shapes or large
  radii.
- **Settings.** Complex or rarely used configuration goes behind a collapsed
  "Advanced" section or a secondary page. The main settings screen shows only
  what most people need, with sensible defaults. Simplify by hiding, never by
  removing features.
- **Copy.** Plain and concrete. No em dashes, no "it's not X, it's Y", no
  "no X, no Y, no Z" triads, no "free forever", no invented metrics or
  testimonials, and no claims about features that don't exist. Voice guide:
  `docs/voice.md` (`tests/unit/copy-lint.test.ts` enforces the mechanical
  part on the site's JSON).
- **Backlog.** `research/ideas.json` feeds the public roadmap board (see
  `research/README.md`). When you build an idea from it, mark it
  `"status": "done"` with the id of its changelog entry.
- **Feature parity.** When you add or remove a capability, update
  `content/feature-parity/<app>.ts` (`status` and `lastReviewed`). The parity
  percentage on each product page comes from there.
- **API routes need a guard.** Every exported handler (GET, POST...) of a
  `route.ts` under `app/api` or `lib/routes` reaches a session or API-key
  guard (the list is `GUARDS` in `scripts/api-route-guards.mjs`), directly or
  through a function in the same file. A route that is public on purpose
  (signed webhook, cron, share link, public page) goes in
  `scripts/api-public-routes.json` with the reason, as `<file>` or, for a
  single public handler next to guarded ones, `<file>#<METHOD>`;
  `tests/unit/api-route-guards.test.ts` fails otherwise. Access tests use
  `tests/unit/access-helpers.ts` (anonymous, other workspace, teammate, owner).
- **Security.** Security bugs never go on the public board or in public
  issues: fix them directly, and report them privately as described in
  [SECURITY.md](SECURITY.md).

## Pull requests

- One change per pull request, with a description of what you tested.
- `main` is protected: a pull request merges only when the `CI result` check
  passes. Turn on auto-merge when you open it (`gh pr merge --auto --merge`)
  and it lands as soon as CI is green. Don't bundle unrelated pull requests
  into a batch branch: a failure then can't be traced to one change.
- Tests find elements by role, label or `data-testid`, not by visible copy
  that may change (a word on a badge, a heading), and don't depend on the
  time of day or on rows other tests left in the shared database.
- On a pull request CI runs only the e2e of the areas the change touches,
  plus a core set (`scripts/e2e-select.mjs`, map in `scripts/e2e-areas.json`).
  Shared code, or a file the map doesn't know, runs the full suite; content,
  docs, `desktop/`, Markdown and the workflows other than `ci.yml` run no
  e2e. Every push to `main` and a nightly
  run test everything, and a failure there opens the issue "CI: main is red".
  A new spec needs a home in `scripts/e2e-areas.json`
  (`tests/unit/e2e-select.test.ts` fails otherwise). Parts are split by
  duration (`scripts/e2e-shard.mjs`, `tests/e2e/timings.json`).
- Disclose AI assistance in the template.
- **Merging is not deploying.** Production builds in batches every 2 hours
  (`docs/deploys.md`). Check with `node scripts/deploy-status.mjs <sha>`
  before saying a change is live. For an urgent fix, add the `deploy-now`
  label before it merges, or run `gh workflow run deploy-production.yml`.
- The author signs the [CLA](CLA.md) once, through the bot comment.
