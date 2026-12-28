# Self-hosting zerosoft

Every app in this repository runs on your own server under the AGPLv3. This
page covers running it in production. For local development, see
[CONTRIBUTING.md](../CONTRIBUTING.md).

## With Docker

```bash
git clone https://github.com/lschiaffino/zerosoft && cd zerosoft
cp .env.example .env          # set NEXTAUTH_URL, NEXTAUTH_SECRET, SHORT_DOMAIN and a sign-in method
docker compose up -d          # http://localhost:3000, put any HTTPS reverse proxy in front
```

Building the image takes about 12 GB of memory (on Docker Desktop, the
memory of its VM, often 8 GB by default): the Next.js build uses up to 10 GB
of Node heap. To change that limit, build with
`docker compose build --build-arg NODE_HEAP_MB=8192`; below what the build
needs, it stops with "JavaScript heap out of memory" or gets killed.

Data lives in two volumes: `zerosoft-data` (the SQLite file) and
`zerosoft-uploads` (attachments). Back them up and you have everything.

Without Docker: `npm ci && NODE_OPTIONS=--max-old-space-size=10240 npm run build && npm start`.

## Database

The app talks to a libSQL database. By default it is a single SQLite file at
`data/zerosoftware.db`: to back up, copy that file. To use a remote
[Turso](https://turso.tech) database instead, set `TURSO_DATABASE_URL` and
`TURSO_AUTH_TOKEN`. No code changes are needed. Migrations run on start.

## Reverse proxy and client IPs

Your reverse proxy must add the client address to `X-Forwarded-For` (nginx:
`proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`; Caddy and
Traefik do it by default). Rate limits per IP read the rightmost entry; with
more than one proxy in a chain, set `TRUST_PROXY_HOPS`.

**If nothing sits in front of the app, set `TRUST_PROXY=0`.** Otherwise a
client can send its own `X-Forwarded-For` and pick its rate-limit bucket. This
includes sign-in by email code: its limits (codes sent, codes checked, the
daily lockout) are counted per IP. With `TRUST_PROXY=0` those limits are shared
by everyone on the server, so if your team signs in by email code, prefer a
reverse proxy over `TRUST_PROXY=0`.

## Crons

Background work runs from HTTP endpoints protected by `CRON_SECRET` (sent as a
Bearer token). On Vercel, `vercel.json` schedules them. Self-hosted, call them
from cron or a systemd timer:

| Endpoint | How often | What it does |
| --- | --- | --- |
| `/api/cron/minute` | every minute | Flow queue (schedules, delays, retries), Cal reminders, workflow steps |
| `/api/cron/tick` | every hour (or more often) | Flow and Robots schedules, webhook retries, daily jobs |
| `/api/cron/robots` | every 5 minutes | Due robot runs, one per workspace in parallel (`ROBOTS_CRON_CONCURRENCY` caps it) |
| `/api/cron/send-render` | every minute | Send document rendering, kept apart for memory |

```bash
* * * * * curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://your-host/api/cron/minute
```

Every job claims its rows before working on them, so overlapping runs are safe.

## Robots and Flow

- **Robots** run in a local headless Chromium by default when `ROBOTS_RUNNER`
  is unset: `npm ci` installs `playwright-core`; add the browser once with
  `npx playwright-core install --with-deps chromium` (or point
  `ROBOTS_CHROMIUM_PATH` at an installed Chrome). `ROBOTS_RUNNER=none`
  disables runs. The same SSRF guard as webhooks blocks private hosts unless
  `ALLOW_PRIVATE_WEBHOOKS=true` or the host is in `ROBOTS_ALLOWED_PRIVATE_HOSTS`.
- **Schedules** use 5-field cron expressions with a time zone; robot intervals
  are at least 15 minutes.
- **Credentials** for integrations (Slack, Google Sheets, Stripe, Notion,
  Discord, Telegram, API keys, logins) live in `/app/flow/credentials`,
  encrypted per workspace. Keep `CREDENTIALS_KEY` (or `NEXTAUTH_SECRET`)
  stable.
- **Code node** needs Vercel Sandbox credentials (`FLOW_CODE_RUNNER=sandbox`
  plus `VERCEL_TOKEN`, `VERCEL_TEAM_ID`, `VERCEL_PROJECT_ID`). Without them it
  stays disabled. User code never runs inside the app process. Runs are capped
  per workspace by `FLOW_CODE_RUNS_PER_HOUR` (default 300) and
  `FLOW_CODE_RUNS_PER_DAY` (default 2000); set either to `unlimited` to lift it.

## Slack for Track

Track's Slack integration (issues from messages, `/track`, synced threads,
channel notifications, link previews, requests from Slack channels and
personal notifications by direct message) uses your own Slack app:

1. Create an app at [api.slack.com/apps](https://api.slack.com/apps) and set
   `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET` and `SLACK_SIGNING_SECRET`.
2. **OAuth & Permissions:** redirect URL `<NEXTAUTH_URL>/api/track/slack/callback`
   and the bot scopes `commands`, `chat:write`, `chat:write.public`,
   `links:read`, `links:write`, `channels:read`, `groups:read`,
   `channels:history`, `groups:history`, `users:read`, `users:read.email`,
   `reactions:read` and `channels:manage` (creating a project's channel).
3. **Slash command** `/track` pointing at `<NEXTAUTH_URL>/api/track/slack/commands`,
   **Interactivity** at `<NEXTAUTH_URL>/api/track/slack/interactions` (with a
   message shortcut for "Create Track issue" and another one, "Send a
   request", with the callback ID `track_ask`) and **Event Subscriptions** at
   `<NEXTAUTH_URL>/api/track/slack/events` (`link_shared` with your domain as
   an unfurl domain, `message.channels`, `message.groups` and
   `reaction_added`). Track settings, Integrations, Slack shows these URLs to
   admins.
4. **App Home:** turn on the Messages tab. Personal notifications arrive there
   as direct messages from the app.

Personal notifications need no extra scope or sign-in: when someone turns them
on in Track settings, Notifications, the app looks up their zerosoft email in
the workspace's Slack (`users:read.email`) and sends that account one direct
message with a link back to Track settings. Notifications start once the person
opens that link while signed in to zerosoft and confirms the account, within
24 hours. Each notification goes only through the Slack app of the workspace it
belongs to. Accounts linked before confirmation existed get no messages until
the person confirms them once from the same settings; Track leaves them a
notice in their inbox.

Requests from Slack (like Linear Asks) are set up per team: a team owner picks
public channels (workspace admins also private channels the app is in) in the
team settings, Integrations, with an optional reaction emoji and template.
People in those channels send a request with the "Send a request" shortcut or
the emoji, with or without a zerosoft account. The request lands in the team's
triage, and status changes and comments are posted in the message thread.
Workspaces that connected Slack before this need to reconnect it once so the
app gets `reactions:read`; the team settings say so while it's missing.

A project can have a Slack channel: from the project's sidebar, create one
named after the project or pick an existing one, and every project update is
posted there. Creating the channel needs `channels:manage`; workspaces that
connected Slack before it need to reconnect once (linking an existing channel
works without it).

If several zerosoft workspaces connect the same Slack, each channel takes
requests for one of them only: the second one can't pick it, and a channel set
up in more than one workspace takes no requests until all but one remove it.
A private channel, and any channel when several workspaces connect the same
Slack, can only be set up by a workspace admin who linked their own Slack
account (Track settings, Notifications) and is a member of the channel. Each
request, and everything synced through a request's thread, checks again that
the channel is still set up there, that no other workspace has it, and that
this person is still linked, still an admin and still in the channel
(`users.conversations`, with the `channels:read` and `groups:read` scopes
above). If not, nothing is read or sent, the team settings show the channel as
paused, and the integration log keeps only the reason (once an hour per channel
for thread updates). Updates already queued for a thread are checked again when
they are sent; if Slack doesn't answer, they are retried. Removing a channel
from requests also stops its request threads from syncing. Settings only list the
private channels where the person's own linked Slack account is a member. A
Slack user's email leads to a zerosoft person (for requests, thread replies,
`/track` and "Create Track issue") only for full members of the connected
Slack with a confirmed email: guests and people from other organizations in
shared channels show up by name only.

## Managed services: bring your own

On Zerosoft Cloud we run a few services for you and bill them by usage.
Self-hosted, you bring your own:

- **AI.** Set `AI_GATEWAY_API_KEY` (Vercel AI Gateway) and, for the platform
  assistant, `OPENROUTER_API_KEY`. Set `AI_FREE_TOKENS_PER_MONTH=unlimited` so
  your own key isn't capped by the cloud quota. Without a key, AI features are
  off and the rest of the app works.
- **WhatsApp for Lines.** Connect a number through the WhatsApp Cloud API
  (Meta) or your own [WAHA](https://waha.devlike.pro) or
  [Evolution API](https://github.com/EvolutionAPI/evolution-api) server from the
  Lines settings. The "managed" option uses our server and is only available
  on the cloud (`GROUPS_BRIDGE_URL` and `GROUPS_BRIDGE_KEY` point at it).
- **Email.** Set `RESEND_API_KEY` and `EMAIL_FROM`. Without it, emails are
  logged to the console.

## Enterprise features

SSO/SAML, SCIM, audit export, custom roles, white-label and multi-workspace
admin live in `ee/` and need a license key in production
(`ZEROSOFT_LICENSE_KEY`). See [ee/README.md](../ee/README.md). Everything else
works without one.

## Environment variables

`.env.example` lists every variable with comments. The main ones:

| Variable | What for |
| --- | --- |
| `NEXTAUTH_URL` | Canonical app URL, for example `https://zerosoft.example.com`. |
| `NEXTAUTH_SECRET` | Session signing. Generate with `openssl rand -base64 32`. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google sign-in. Create at [console.cloud.google.com/apis/credentials](https://console.cloud.google.com/apis/credentials) with the redirect URI `<NEXTAUTH_URL>/api/auth/callback/google`. The Gmail and Google Calendar integrations use the same client (redirect URIs in `.env.example`). |
| `RESEND_API_KEY` / `EMAIL_FROM` / `RESEND_EMAIL_DOMAIN` | Transactional email and sign-in by email code. Unset: emails are logged to the console. |
| `EMAIL_LOGIN_DISABLED` | `true` turns off sign-in by email code. |
| `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` | Optional remote libSQL database. Unset: local SQLite file at `data/zerosoftware.db`. |
| `DEMO_MODE` | `true` makes everyone the shared demo user, with no sign-in. Ignored when `NODE_ENV=production` unless `DEMO_MODE_ALLOW_PRODUCTION=true`. Never on a real deployment. |
| `SHORT_DOMAIN` | Public domain shown in short URLs, for example `zs.example.com`. No trailing slash. |
| `NEXT_PUBLIC_SITE_URL` | Public site URL for canonical links, sitemap and structured data. |
| `NEXT_PUBLIC_GITHUB_REPO` | `owner/name` of the source repository the site links to. Set it in a fork. |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob for uploads. Required on Vercel. Elsewhere, unset: files go to `UPLOADS_DIR` (default `data/uploads`) and are always served through access-checked routes. |
| `CRON_SECRET` | Required in production for the cron endpoints above. |
| `STATUS_AGENT_TOKEN` / `ALERT_EMAIL` | Status monitoring: the token for the watcher API and who gets alert emails. See [status.md](status.md). |
| `ENCRYPTION_KEY` | Encrypts OAuth tokens and webhook secrets at rest. Unset: derived from `NEXTAUTH_SECRET`. |
| `CREDENTIALS_KEY` | Optional dedicated key for Flow and Robots credentials (AES-256-GCM, bound to each workspace). Rotating it means re-entering saved credentials. |
| `FLOW_CODE_RUNNER` | `sandbox` or `none`. See "Robots and Flow". |
| `ROBOTS_RUNNER` | `sandbox`, `local` or `none`. Default: `sandbox` on Vercel, `local` elsewhere when `playwright-core` is installed. |
| `VERCEL_TOKEN` / `VERCEL_PROJECT_ID` / `VERCEL_TEAM_ID` | On Vercel, Link custom domains are added to the project through the Vercel API. Self-hosted, leave unset: domains are verified by DNS. |
| `APP_HOSTS` | Extra hostnames that serve the app (comma-separated), so they aren't treated as custom short-link domains. |
| `TRUST_PROXY_HOPS` / `TRUST_PROXY` | Client IP for rate limits. See "Reverse proxy and client IPs". |
| `ALLOW_PRIVATE_WEBHOOKS` | `true` allows webhooks and robots to reach private hosts and plain http (self-hosting on a private network). Never on a public server. |
| `AI_GATEWAY_API_KEY` / `AI_MODEL` | AI features through the Vercel AI Gateway. |
| `OPENROUTER_API_KEY` / `ASSISTANT_MODEL` | The platform assistant (Cmd+J). |
| `AI_FREE_TOKENS_PER_MONTH` / `AI_RATE_LIMIT_PER_MINUTE` / `AI_ENABLED` | AI quota per workspace, rate limit, and an off switch. |
| `ZEROSOFT_LICENSE_KEY` | Enterprise license key for `ee/` features (optional). |
| `ADMIN_EMAILS` | Emails that can see the feedback, roadmap and changelog admin pages. |
| `FEATURE_PRIORITY_EMAILS` | Emails (comma-separated) whose feature requests to the assistant go to the top of the internal backlog and are always accepted for building. Server only. |
| `BACKLOG_GITHUB_REPO` / `BACKLOG_GITHUB_TOKEN` | Optional. Each feature request the assistant records (and each priority bump) is also filed as an issue in this private repo (`owner/name`), labeled `from-assistant` and `priority`, with an opaque requester id instead of names or emails. The token needs read and write access to issues. Unset: nothing is sent. |
| `GIPHY_API_KEY` / `TENOR_API_KEY` / `GIF_PROVIDER` | GIF search in the emoji panel of Lines and Inbox (the GIFs tab). One key is enough; with both, GIPHY wins unless `GIF_PROVIDER=tenor`. Unset: the tab says GIF search isn't set up and the rest works. The key stays on the server. |

Social network apps (Meta, LinkedIn, X, TikTok, YouTube, Threads) are covered
in [social-networks.md](social-networks.md).
