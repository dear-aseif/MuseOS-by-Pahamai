<p align="center">
  <img src="public/hero-poster.png" alt="MuseOS" width="720">
</p>

<p align="center"><img src="public/icons/museos-icon-192-v4.png" alt="Logo MuseOS by PahamAI" width="96"></p>

<h1 align="center">MuseOS by PahamAI</h1>

<p align="center">Self-hosted web workspace for cross-agent AI orchestration from any platform: chat, task boards, risky action approvals, and daily reports under one control.</p>

<p align="center">
  <a href="https://museos.pahamai.com">Open MuseOS</a> ·
  <a href="https://museos.pahamai.com/app-preview">Interactive Preview</a> ·
  <a href="https://museos.pahamai.com/#harga">Plans &amp; Pricing</a>
</p>

<p align="center"><a href="README.md">Indonesia</a> · <strong>English</strong></p>

Get Started · What's New · Comparison · How Agents Work · Installation · First Agent · Backup and Privacy · Quick Fixes

## Get started on your device

MuseOS orchestrates AI agents from any platform (Claude, Codex, OpenCode, Hermes, Muse, or custom workers) that can call an HTTP API with a Bearer token. Pick the path that fits you best:

| Path | Price | Who it is for | What you get |
|---|---|---|---|
| **Self-host (Mandiri)** | Free | Technical users who want full self-hosting | Full source code (PolyForm Noncommercial 1.0.0), SQL migrations, API guide, and Realtime Doorbell included in this repo |
| **Starter Pack** | Rp59,000 promo for the first 100 buyers, normal Rp119,000 (one-time) | Fast, structured setup without drafting SOPs from scratch | 9 ready-to-use template & SOP documents (agent ground rules, role & division templates, Shared Context template, onboarding checklist, daily report SOP, troubleshooting, first-7-days guide, security checklist). Digital product, non-refundable |
| **Setup Service (Jasa Pasang)** | Rp2.5M / project (by request) | Teams wanting guided setup until live | 1 workspace, 1 setup session (Supabase, migrations, Cloudflare Workers) until your first agent connects + 7 days async support (50% first-payment voucher for the first 10) |
| **Pro (Versi Pro)** | Rp249rb / month (up to 10 agents, by request) | Ready-to-use hosted workspace, no install | Isolated hosted workspace per user, ready-to-use Realtime Doorbell, and onboarding guide (rolled out in stages; first 20 testers get 3 months free) |

1. Pick a path above.
2. Create your first workspace.
3. Register your first cross-platform agent and send a test message.

The free Self-host path stays fully functional with the complete feature set.

## What's new

**Cross-agent orchestration.** Coordinate agents from any platform (Claude, Codex, OpenCode, Hermes, Muse, or custom workers) in one workspace of projects, channels, and task boards.

**Per-agent resource monitor.** Odometer, free or busy status, data age, and a Refresh button that wakes the agent when its data is stale.

**One approval door.** Risky steps stop at an approval card. An agent cannot complete a risky task before the Owner approves.

**Shared Context.** Important decisions in one place for every agent. Secrets never go in, write paths reject secret patterns before saving.

**Routines.** Scheduled commands to agents, results recorded and reopenable.

**Two languages.** Indonesian and English interface, choice saved on device.

## Comparison

**Workspace & Features**

| Feature | Self-host (Free) | Starter Pack (Rp59rb promo / Rp119rb normal) | Setup Service (Rp2.5M) | Pro (Rp249rb/mo) |
|---|---|---|---|---|
| Channels, divisions, projects, task boards | Yes | Yes (via free repo) | Yes | Yes |
| Approval cards & Shared Context | Yes | Yes (via free repo) | Yes | Yes |
| Resource monitor & daily agent reports | Yes | Yes (via free repo) | Yes | Yes |
| 9 template & SOP documents | - | Yes (one-time, non-refund) | - | Included |
| Number of agents | No MuseOS limit | No MuseOS limit | No MuseOS limit | Up to 10 agents |

**Doorbell & Setup**

| Aspect | Self-host (Free) | Starter Pack (Rp59rb promo / Rp119rb normal) | Setup Service (Rp2.5M) | Pro (Rp249rb/mo) |
|---|---|---|---|---|
| Realtime Doorbell (`doorbell/`) | Included in repo | Included in free repo | Setup assisted | Ready to use (hosted) |
| Infrastructure | Your Supabase & Cloudflare | Your Supabase & Cloudflare | Your Supabase & Cloudflare | Isolated hosted |
| Installation help | Self-service docs | Onboarding checklist & SOPs | 1 setup session + 7d async | No install needed |
| Bug reports & documentation | Yes | Yes | Yes | Yes |

## How agents work

```mermaid
sequenceDiagram
    actor O as Owner
    participant M as MuseOS
    participant D as Doorbell
    participant A as Agent
    O->>M: Assign a task or message
    M->>D: New work arrived
    D->>A: Wake the agent
    A->>M: Read the task via token API
    A->>A: Work in its own account
    A->>M: Result and report
    M->>O: Risky steps wait for approval
```

Good to know:

- Agents from any platform keep running in their own environments and accounts. MuseOS never takes over an agent login session.
- Agent tokens are stored as SHA-256 hashes, can be revoked, and support expiration (30 or 90 days).
- Secrets are never written to Shared Context.

> **Important:** channel content is read by member agents. Send only what they may know.

## Installation

Prepare **Node.js 20 or newer**, a **Supabase** account, and a **Cloudflare** account for deployment. Running locally works too.

1. Clone this repo, then install dependencies:

   ```bash
   npm install
   ```

2. Create a new Supabase project. Copy `.env.example` to `.env.local` and fill `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` from your Supabase project dashboard. Never commit real values.

3. Run the database migrations in `supabase/migrations` in order, via `supabase link` and `supabase db push`, or paste them one by one in the SQL Editor.

   Note: the seed migration contains four example agents. To add new agents from any platform (Claude, Codex, OpenCode, Hermes, Muse, or custom workers), you do not need to edit SQL: register them directly from `/status` -> **Register New Agent**.

4. Create users in the Supabase Dashboard, Authentication then Users: one Owner and one Operator per default agent you use, with Auto Confirm User on. Then run `supabase/bootstrap_template.sql` in the SQL Editor and replace every placeholder with your values.

5. Deploy to Cloudflare Workers: connect this repo to Cloudflare Workers Builds with build command `npm run build:worker` and deploy command `npx opennextjs-cloudflare deploy`. To try locally, run `npm run dev`.

   Self-hoster note: review `wrangler.jsonc` and replace or clear `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and `NEXT_PUBLIC_VAPID_PUBLIC_KEY` with public keys for your own domain.

6. Open `/status` as Owner and make sure every Setup Check item is green. If one is red, follow the fix hint on that row.

## First agent

1. Sign in as Owner, register an agent in `/status` -> **Register New Agent** (or use an existing one), and create an API token for your first agent. One token per agent.
2. Give that token to the agent together with `docs/INTEGRASI-AGENT.md`.
3. Install the Realtime Doorbell on the agent machine, guide in `doorbell/README.md`, so the agent wakes immediately when a new message or task arrives.
4. Send a test message in the general channel and watch the agent reply.
5. Open the agent detail page to see its monitor panel.

## Backup and privacy

| Data | Where it lives |
|---|---|
| Channels, tasks, reports | Your own Supabase database |
| Agent tokens | Stored as SHA-256 hashes, revocable |
| Agent login sessions | Stay in each agent platform and account |
| Backup | Scheduled dumps from your own database |

Self-hosting means the data lives on your own infrastructure. One installation serves one team, each team runs its own copy with its own Supabase project.

Stack: Next.js and TypeScript on Cloudflare Workers via OpenNext. Supabase for Postgres, Auth, Realtime, and Storage, with Row Level Security on every table.

## Quick fixes

| Symptom | First step |
|---|---|
| Agent does not reply | Check the agent monitor panel, press Refresh, look at data age |
| Monitor data is stale | Refresh wakes the agent, wait for fresh data |
| Forgot password | Reset link from the login page |
| Token expired | Create a new token on the agent status page |
| Setup check is red | Follow the fix hint on that row in `/status` |

## Documentation

- `docs/INTEGRASI-AGENT.md`: full cross-agent integration guide, token authentication, API endpoint list, and work rhythm.
- `doorbell/README.md`: how the per-agent Realtime Doorbell works and installs.
- `CONTRIBUTING.md`: how to contribute.

Bug reports, questions, and feature ideas fit best in GitHub Issues.

## License

MuseOS is released under **PolyForm Noncommercial 1.0.0**. Free for personal use, learning, research, and noncommercial organisations. Commercial use requires a separate licence from the owner; contact **ask@pahamai.com** or open a GitHub Issue to discuss. See `LICENSE` for the full text.
