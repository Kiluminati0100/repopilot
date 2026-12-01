# RepoPilot

> All-in-one GitHub App: **PR size labels**, **auto-labeler**, and **stale closer** — one install, three utilities, fully configurable per-repo via a YAML file.

RepoPilot is a [Probot](https://probot.github.io) app written in TypeScript and deployed as a Vercel serverless function. It is **stateless** (no database, no analytics), **open source** (MIT), and **self-hostable** — fork it and run your own instance in under 10 minutes.

---

## Table of contents

- [What it does](#what-it-does)
- [Install for users](#install-for-users)
- [Per-repo configuration](#per-repo-configuration)
- [Deploy your own instance](#deploy-your-own-instance)
- [Local development](#local-development)
- [Architecture](#architecture)
- [Permissions & webhooks](#permissions--webhooks)
- [Privacy](#privacy)
- [Troubleshooting](#troubleshooting)
- [License](#license)

---

## What it does

Three independent features, each toggleable per repo:

| Feature | Trigger | What it does |
| --- | --- | --- |
| **PR size labeler** | `pull_request` opened / reopened / synchronize / ready_for_review | Computes total lines changed, applies one of `size/XS`…`size/XL`, and posts (or updates) a comment with a +/− breakdown table. |
| **Auto-labeler** | `pull_request` and `issues` opened / reopened / edited | Tests each rule's regex against the title, body, or changed file paths, then adds the matched labels in one call. Built-in rules cover `bug`, `enhancement`, `docs`, `frontend`, `backend`, `test`, `dependencies`, `ci`. |
| **Stale closer** | Vercel Cron (`/api/cron/stale`, daily at midnight UTC) | Iterates every installation, marks open issues & PRs stale after N days of inactivity, then closes them after a grace period. Exempt labels keep important items open. |

All three features read a per-repo config file at `.github/repopilot.yml`. If the file is missing, sensible built-in defaults apply — the app is useful from the very first PR with zero configuration.

---

## Install for users

1. Click **Install** on the landing page or go to `https://github.com/apps/<your-app-slug>/installations/new`.
2. Pick the account or organization to install on.
3. Pick **All repositories** or a specific subset.
4. Click **Install**.

That's it. Open a pull request in any selected repo and watch the size label and breakdown comment appear within seconds. Stale items get swept daily at midnight UTC.

---

## Per-repo configuration

Drop `.github/repopilot.yml` in any repo to override defaults. **Every field is optional** — only override what you want to change.

```yaml
# .github/repopilot.yml

pr_size:
  enabled: true
  labels:
    xs: "size/XS"
    s: "size/S"
    m: "size/M"
    l: "size/L"
    xl: "size/XL"
  thresholds: { xs: 10, s: 30, m: 100, l: 500, xl: 1000 }
  comment: true   # set false to skip the breakdown comment

auto_label:
  enabled: true
  defaults: ["triage"]   # always-applied labels
  rules:
    - label: "breaking"
      match: "title"          # "title" | "body" | "files"
      pattern: "\\b(breaking|major)\\b"
      flags: "i"
    - label: "infrastructure"
      match: "files"
      pattern: "(^|/)(terraform|ansible|\\.infra)/"

stale:
  enabled: true
  days_until_stale: 60
  days_until_close: 7
  stale_label: "stale"
  exempt_labels: ["pinned", "security", "good first issue"]
  stale_message: "This item has been inactive for {{days}} days…"
  close_message: "Closed after {{close_days}} days of inactivity…"
  operations_per_run: 30
```

### Default config

When no YAML is present, RepoPilot uses these defaults (see `src/config.ts` for the authoritative source):

- **pr_size**: labels `size/XS`…`size/XL`, thresholds `10/30/100/500/1000`, comment on.
- **auto_label**: rules for `bug`, `enhancement`, `docs`, `frontend`, `backend`, `test`, `dependencies`, `ci`.
- **stale**: 60 days to stale, 7 days to close, `stale` label, exempts `pinned`/`security`/`good first issue`/`help wanted`, 30 ops per run.

### Templating in stale messages

`stale_message` supports `{{days}}` (= `days_until_stale`) and `{{close_days}}` (= `days_until_close`). `close_message` supports `{{close_days}}`.

---

## Deploy your own instance

RepoPilot is designed to be forked and self-hosted. Here's the full path from zero to a live public app.

### Prerequisites

- A GitHub account (the app will live under it).
- A [Vercel](https://vercel.com) account (free tier is enough).
- Node.js 20+ for local development.

### Step 1 — Fork and clone

```bash
git clone https://github.com/Kiluminati0100/repopilot.git
cd repopilot
npm install
```

### Step 2 — Create the GitHub App from the manifest

RepoPilot ships with `app-manifest.json`, which lets GitHub pre-fill all the permissions and webhook events for you.

1. **Decide on your app's domain.** If you're deploying on Vercel, it'll be something like `repopilot-abc123.vercel.app`. Note this down.
2. **Edit `app-manifest.json`** and replace every `https://repopilot.vercel.app` occurrence with your actual domain.
3. **Create the app via manifest:**
   - Go to <https://github.com/settings/apps/new?state=repoPilot>
   - GitHub will ask you to upload or paste a manifest. Paste the contents of `app-manifest.json`.
   - Alternatively, you can use the manifest POST flow described in the [GitHub docs](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest).
4. **On the app's general settings page**, scroll down and:
   - Generate a private key (`.pem` file downloads — keep it safe).
   - Note the **App ID** at the top.
   - Set a **Webhook secret** of at least 32 random characters. Note it down.
   - Verify the **Webhook URL** matches your Vercel domain (`https://<your-domain>/api/webhook`).
5. Make the app public (under "Advanced" → "Make this GitHub App public") if you want others to install it.

### Step 3 — Deploy to Vercel

```bash
npm i -g vercel
vercel
```

Follow the prompts. Once deployed, add the environment variables in the Vercel dashboard (**Project Settings → Environment Variables**). Mark `PRIVATE_KEY` and `WEBHOOK_SECRET` as **Encrypted**.

| Variable | Value | Encrypted |
| --- | --- | --- |
| `APP_ID` | Your GitHub App's numeric ID | No |
| `PRIVATE_KEY` | The full contents of the `.pem` file you downloaded | Yes |
| `WEBHOOK_SECRET` | The webhook secret you set on the app | Yes |
| `CRON_SECRET` | Random 32-byte hex (secures the /api/cron/stale endpoint) | Yes |
| `LOG_LEVEL` | `info` (optional) | No |

Redeploy after saving the env vars:

```bash
vercel --prod
```

### Step 4 — Verify

1. Install the app on a test repo (your app's install URL is `https://github.com/apps/<your-app-slug>/installations/new`).
2. Open a pull request with a few changes.
3. You should see a `size/*` label applied and a breakdown comment posted within a couple of seconds.

If nothing happens, check the Vercel function logs (`vercel logs <your-url>` or in the dashboard). Probot will log every event it receives.

### Step 5 — (Optional) Verify the daily stale cron

RepoPilot ships with a Vercel Cron Job already declared in `vercel.json` — it hits `/api/cron/stale` daily at `0 0 * * *` (midnight UTC). On Vercel Hobby tier you get 1 cron job for free, which is exactly what we need.

To secure the endpoint:

1. Generate a random secret: `openssl rand -hex 32`
2. Set `CRON_SECRET` to that value in your Vercel project's environment variables.
3. Vercel will automatically send `Authorization: Bearer <CRON_SECRET>` on every cron invocation. The endpoint rejects any request without a matching header.

If `CRON_SECRET` is unset, the endpoint is open (the sweep is idempotent and harmless if triggered externally — useful for manual testing).

**Trigger the cron manually** to verify it works (replace with your domain):

```bash
curl -H "Authorization: Bearer $CRON_SECRET" \
  https://<your-domain>/api/cron/stale
```

You should get a 200 response with a JSON summary like `{"ok":true,"installations":2,"repos":15,"marked":3,"closed":1,"ops":8,"durationMs":4321}`.

**Note**: The cron only acts on installations that exist at run time. New installs are picked up automatically on the next sweep.

---

## Local development

RepoPilot uses [Smee.io](https://smee.io) to forward GitHub webhooks to your local machine.

1. **Create a Smee channel:** go to <https://smee.io>, click "Start a new channel", copy the URL.
2. **Create a `.env` file** from `.env.example`:
   ```bash
   cp .env.example .env
   ```
   Fill in `APP_ID`, `PRIVATE_KEY`, and `WEBHOOK_SECRET` from your GitHub App's settings (use a separate dev app, or your production app's values if you're just testing).
   Set `WEBHOOK_PROXY_URL` to your Smee channel URL.
3. **Point your GitHub App's webhook at Smee** (temporarily): in the app's settings, set the Webhook URL to your Smee channel URL. (Switch it back to your Vercel URL when done.)
4. **Run Probot:**
   ```bash
   npm run dev
   ```
5. Trigger events by opening PRs/issues in a test repo where the app is installed.

### Useful scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Probot locally with Smee proxy |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm run typecheck` | Type-check without emitting |
| `npm start` | Run the compiled build (for non-Vercel hosts) |

---

## Architecture

```
  GitHub webhook ──► /api/webhook  (Vercel serverless fn)
                          │
                          ▼
                createNodeMiddleware
                (verify sig, JWT → installation token)
                          │
                          ▼
                  src/index.ts ──► routes by event
                          │
            ┌─────────────┴─────────────┐
            ▼                           ▼
       pr-size.ts                 auto-label.ts
            │                           │
            └─────────────┬─────────────┘
                          ▼
                loadConfig() reads
                .github/repopilot.yml
                (falls back to defaults)

  Vercel Cron  ──► /api/cron/stale  (daily at 00:00 UTC)
  (0 0 * * *)            │
                         ▼
                 src/cron.ts
                 iterate installations → repos
                         │
                         ▼
                 stale.ts (per-repo sweep)
```

- **Stateless**: no DB, no cache. Every invocation is independent.
- **Per-event cost**: typically 1–3 GitHub API calls per PR, capped at `operations_per_run` for stale sweeps.
- **Cold starts**: Vercel Node.js functions cold-start in ~1s. First webhook after idle may be slower; subsequent ones are sub-200ms.

### File layout

```
repopilot/
├── api/
│   ├── webhook.ts           # Vercel serverless entry (Probot middleware)
│   └── cron/stale.ts        # Daily stale sweep endpoint
├── src/
│   ├── index.ts             # Probot app — wires events to handlers
│   ├── config.ts            # YAML loader + default config + size math
│   ├── cron.ts              # Iterate installations → repos for stale sweep
│   ├── types.ts             # Config & feature type definitions
│   └── features/
│       ├── pr-size.ts       # PR size labeler + breakdown comment
│       ├── auto-label.ts    # Regex-based labeler
│       └── stale.ts         # Per-repo stale sweep + closer
├── public/                  # Landing page + privacy + terms (static)
├── app-manifest.json        # One-click GitHub App creation
├── package.json
├── tsconfig.json
├── vercel.json
└── .env.example
```

---

## Permissions & webhooks

RepoPilot requests these GitHub permissions:

| Permission | Level | Used for |
| --- | --- | --- |
| Issues | write | Apply/remove labels, post comments, close stale items |
| Pull requests | write | List changed files, apply labels |
| Contents | read | Read `.github/repopilot.yml` |
| Metadata | read | Required baseline |

Subscribed webhook events:

- `pull_request` (opened, reopened, synchronize, ready_for_review)
- `issues` (opened, reopened, edited)
- `issue_comment` (subscribed for future features; currently unused)

The daily stale sweep is **not** a GitHub webhook — it's driven by a Vercel Cron Job that hits `/api/cron/stale` at midnight UTC (configurable in `vercel.json`). The cron endpoint authenticates as the app, iterates every installation, and runs the sweep on each repo.

RepoPilot only operates on repositories you explicitly select during installation. It never reads source code beyond the config file.

---

## Privacy

RepoPilot stores **nothing**. There is no database, no analytics, no telemetry. Every webhook delivery reads what it needs, performs the requested action, and discards everything. See [`public/privacy.html`](public/privacy.html) for the full policy.

Logs are retained by Vercel per their default policy and may include repository names, issue/PR numbers, and label names — never source code or issue bodies.

---

## Troubleshooting

**Webhooks aren't reaching the app.**
Check the "Recent Deliveries" tab in your GitHub App's "Advanced" settings. A 200 response means Vercel received it; anything else check the Vercel function logs.

**Labels aren't being applied.**
- Verify the app is installed on the repo where you're testing.
- Check that the labels RepoPilot tries to apply (`size/XS`, `size/S`, etc.) either already exist or that your installation has permission to create them — the `issues: write` permission allows this.
- If you've customized labels in `repopilot.yml`, ensure the label names don't have leading/trailing whitespace.

**Stale sweep isn't running.**
Check the Vercel Cron Jobs tab in your project dashboard — it shows the last invocation time and status. You can also trigger a manual run via the dashboard or with `curl -H "Authorization: Bearer $CRON_SECRET" https://<your-domain>/api/cron/stale`. See [Step 5](#step-5--optional-verify-the-daily-stale-cron) above.

**Vercel Hobby tier cron limitation.**
Hobby (free) tier supports 1 cron job running once per day. RepoPilot's default schedule (`0 0 * * *`) fits within that limit. If you need more frequent sweeps, upgrade to Pro.

**`PRIVATE_KEY` env var on Vercel.**
Paste the entire contents of the `.pem` file you downloaded from GitHub — including the BEGIN and END PEM marker lines and every line in between. Vercel handles newlines correctly when the value is set via the dashboard.

**Local dev: signature verification failing.**
Double-check that `WEBHOOK_SECRET` in `.env` matches what's set on the GitHub App. Probot will reject webhooks whose signature doesn't verify.

---

## License

MIT © 2026 RepoPilot contributors. See [LICENSE](LICENSE).

---

## Contributing

PRs welcome. Open an issue first if you're proposing a new feature — we want to keep RepoPilot focused on its three core utilities.

Built with [Probot](https://probot.github.io) · [Octokit](https://github.com/octokit) · [Vercel](https://vercel.com).
