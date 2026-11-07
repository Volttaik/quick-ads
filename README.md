# Quick Ads

Quick Ads is an **advertisement submission platform**. Advertisers create and
submit advertisements on the website. A centrally operated WhatsApp service,
deployed separately, claims approved submissions from the database queue and
distributes them through the platform owner's connected WhatsApp account.

Advertisers never connect a WhatsApp phone, scan a QR code, request a pairing
code, choose recipients, manage groups or start campaigns.

## Architecture

```
Advertiser browser
  └── Next.js application (App Router, Vercel)
        ├── accounts, advertisement submission form, submission status
        ├── Turso Cloud (users, advertisements, advertisement_submissions, media)
        ├── Cloudflare R2 (advertisement media)
        └── HMAC-signed internal API for the bot

Platform owner
  └── WhatsApp service (Node.js + Baileys, Railway)
        ├── owner-only web console at the service URL
        ├── QR / phone-pairing connection and persistent session
        ├── submission polling, atomic claim, lease heartbeat
        ├── media download from signed R2 URLs
        └── distribution + result reporting to the main application
```

- This repository — customer website and backend.
- [`quick-ads-whatsapp-service`](https://github.com/Volttaik/quick-ads-whatsapp-service)
  — independent bot and owner console, deployed separately. It never writes to
  Turso directly; all reads and writes use the signed internal endpoints below.
- `db/migrations/` — versioned SQL applied automatically on first use and by
  `npm run db:migrate`.

### Submission lifecycle

```
draft ──submit──> pending ──claim──> processing ──result──> published
                     ^                    │
                     └──── retry ─────────┴──> failed (attempts exhausted)
archive ──────────────────────────────────────> cancelled
```

- The browser only writes advertisements and their media to the website backend.
- A submission row is created in the same write as the advertisement.
- The bot claims one row atomically with a 15-minute lease, renews it while
  working, and reports per-destination results.
- A failed attempt is requeued with exponential backoff while
  `attempts < max_attempts` (default 3). Exhausted submissions become `failed`
  and can be retried from the owner console.
- Expired leases are recovered automatically: the submission returns to
  `pending`, or becomes `failed` if no attempts remain.
- Only the bot result endpoint marks an advertisement `published`; submitting
  never does.

## Security model

- Passwords use bcrypt; sessions are random tokens stored as SHA-256 hashes in
  httpOnly cookies. Every dashboard query is scoped by `owner_id`.
- `/app/*` is protected server-side in `app/app/layout.tsx`.
- Internal bot routes require an HMAC-SHA256 signature over
  `timestamp.METHOD.path.rawBody` with a 5-minute clock window.
- The owner console lives in the Railway service, not the customer app, and is
  protected by `OWNER_PASSWORD` with a signed httpOnly session cookie. The
  console can be disabled entirely by leaving `OWNER_PASSWORD` unset.
- R2 uploads use short-lived presigned PUT URLs with type and size validation.
  The bot receives a public or presigned download URL from the website; it never
  assumes a private object is public.
- The bot distributes only to recipients who opted in (or the owner's explicit
  allowlist) and groups the owner authorized. Group membership is never
  harvested for private advertising; `STOP` excludes a number immediately.
- `advertisement_distributions` rows are written as each destination succeeds
  and are returned as `alreadySent` on a retry, so a failed attempt or service
  restart cannot send the same advertisement twice. Status views are never
  inferred from a successful send.

## Local development

Requirements: Node.js 20+.

```bash
cd quick-ads
npm install
cp .env.example .env.local
npm run dev
```

Without `TURSO_DATABASE_URL`, local development uses `.data/quick-ads.db` and
applies migrations automatically. With Turso configured, run migrations
explicitly when deploying:

```bash
npm run db:migrate
```

The bot is a separate repository and runs on its own:

```bash
git clone https://github.com/Volttaik/quick-ads-whatsapp-service.git
cd quick-ads-whatsapp-service
npm install
cp .env.example .env
# set QUICK_ADS_API_URL, WHATSAPP_SERVICE_SECRET, OWNER_PASSWORD and destinations
npm start
```

Then open `http://localhost:3001`, sign in with `OWNER_PASSWORD`, and connect
the Quick Ads WhatsApp account (QR or pairing code). The advertiser website does
not expose this page.

## Environment variables

Main application — see [`.env.example`](./.env.example):

| Variable | Purpose |
| --- | --- |
| `APP_URL` | Public website URL used in emails and links |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Turso database |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | R2 storage |
| `R2_PUBLIC_URL` | Optional public media domain; otherwise download URLs are signed |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Transactional email |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | Support address on the Help page |
| `WHATSAPP_SERVICE_SECRET` | Shared HMAC secret for internal routes (24+ chars) |

The bot's own variables (`QUICK_ADS_API_URL`, `OWNER_PASSWORD`,
`WHATSAPP_DATA_DIR`, `DISTRIBUTION_RECIPIENTS`, `DISTRIBUTION_GROUPS`,
`PUBLISH_STATUS`, polling and retry settings) are documented in the
[bot repository's README](https://github.com/Volttaik/quick-ads-whatsapp-service).
`WHATSAPP_SERVICE_SECRET` must be identical on both services.

## Deployment

### Vercel (website)

1. Import this repository with the root directory set to the repository root.
2. Build command `npm run build`.
3. Set the main-application variables above. `WHATSAPP_SERVICE_SECRET` is
   server-only. `WHATSAPP_SERVICE_URL` is no longer used.
4. Run `npm run db:migrate` once against Turso before the first deploy.
5. Configure R2 CORS to allow `PUT` from the Vercel domain.

### Railway (WhatsApp service)

1. Create a service from the `quick-ads-whatsapp-service` repository with the
   root directory set to the repository root. Its `railway.json` uses Nixpacks,
   `npm start` and health path `/health`.
2. Mount a persistent volume at `/data` and set `WHATSAPP_DATA_DIR=/data`.
3. Set `QUICK_ADS_API_URL`, the same `WHATSAPP_SERVICE_SECRET`,
   `OWNER_PASSWORD`, and the distribution variables above.
4. Generate a public domain. Open that domain, sign in as the owner, and connect
   the Quick Ads WhatsApp account with a QR code or pairing code.
5. The website does not need the Railway URL and cannot reach the owner console.

## Internal API contract

All routes require `x-quickads-timestamp` and `x-quickads-signature`. Signatures
cover `timestamp.METHOD.path.rawBody`.

| Route | Direction | Purpose |
| --- | --- | --- |
| `POST /api/internal/submissions/claim` | service → app | Atomically claim one pending submission |
| `GET /api/internal/submissions/stats` | service → app | Queue counts and recent submissions |
| `POST /api/internal/submissions/:id/heartbeat` | service → app | Renew the processing lease |
| `POST /api/internal/submissions/:id/result` | service → app | Record `published` or `failed` plus destination results |
| `POST /api/internal/submissions/:id/sent` | service → app | Record a destination immediately; returned in `alreadySent` on retry |
| `POST /api/internal/submissions/:id/requeue` | service → app | Owner retry of a failed/cancelled submission |
| `GET /api/internal/whatsapp/audience?status=subscribed` | service → app | Consented recipients for distribution |
| `GET /api/internal/whatsapp/audience?count=1` | service → app | Audience counts for the owner console |
| `POST /api/internal/whatsapp/audience/opt-in` | service → app | Store voluntary opt-in and report whether a welcome is due |
| `POST /api/internal/whatsapp/audience/opt-out` | service → app | Store STOP/unsubscribe |
| `POST /api/internal/whatsapp/audience/welcome` | service → app | Mark the welcome message as sent (never repeats) |
| `GET /api/internal/whatsapp/groups` | service → app | Discovered groups (`?authorized=1` for distribution) |
| `POST /api/internal/whatsapp/groups/sync` | service → app | Upsert groups the account belongs to; new groups stay unauthorized |
| `POST /api/internal/whatsapp/groups/authorize` | owner console → app | Owner authorizes/revokes a discovered group |
| `POST /api/internal/whatsapp/receipts` | service → app | Genuine delivery/read receipts by message id |
| `GET /health` | Railway | Public service health check |

The bot serves its owner console on `/` and `/owner`, with owner-session JSON at
`/owner/status`. These routes are not part of the HMAC contract and are not
available from the customer website.

## Testing

```bash
npm run typecheck
npm run build
```

The bot's checks (`npm run check`) live in its own repository.

Verified locally against an isolated database: submit → claim → publish,
duplicate-claim prevention, retry backoff, attempt exhaustion, owner requeue,
expired-lease recovery, queue stats, dashboard counts, media downloaded once for
all destinations, and owner-console authentication/logout. Real WhatsApp
delivery requires a paired account and is reported separately.

## Operational notes

- A WhatsApp disconnection does not delete a submission. The bot waits for the
  connection, renews its lease, and reports a retryable failure if the wait
  expires; the queue then retries it.
- `published` means at least one destination accepted the advertisement. The
  per-destination summary records every failure.
- The WhatsApp session lives on the Railway volume. Without a volume, a redeploy
  requires a new QR scan.
- Legacy campaign tables from the earlier self-service design are no longer
  read or written by the application. The platform audience and authorized
  groups live in `whatsapp_audience` and `whatsapp_broadcast_groups`
  (migration `005_whatsapp_audience.sql`).
