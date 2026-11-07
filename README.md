# Quick Ads

Quick Ads is a **paid advertising platform**. Advertisers create an
advertisement, choose a one-off campaign package and pay through Paystack. Only
a server-verified payment makes the advertisement eligible for distribution by
the centrally operated WhatsApp service, which is deployed separately and uses
the platform owner's connected WhatsApp account.

Packages (one payment per campaign, never a subscription):

| Package | Price | Reach target |
| --- | --- | --- |
| Small Campaign | ₦2,000 | 100+ |
| Medium Campaign | ₦5,000 | 500+ |
| Mega Campaign | ₦10,000 | 1,000+ |

Advertisers never connect a WhatsApp phone, scan a QR code, request a pairing
code, choose recipients, manage groups or start campaigns.

## Architecture

```
Advertiser browser
  └── Next.js application (App Router, Vercel)
        ├── accounts, advertisement submission and package selection
        ├── Paystack checkout + server-verified webhook/callback
        ├── Turso Cloud (users, advertisements, orders, payments, submissions, media)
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

### Campaign lifecycle

```
draft ──choose package──> awaiting_payment ──verified payment──> pending
                                                                    │
                                                              claim ▼
                                                              processing ──result──> published
                                                                    │
                                                                    └── retry ──> failed (attempts exhausted)
archive (unpaid) ──────────────────────────────────────────────────────────────> cancelled
```

- The browser only writes advertisements, their media and an unpaid order. The
  queue row for a submission is inserted **after** Paystack verification, not
  when the form is submitted.
- A failed, abandoned or cancelled checkout leaves the advertisement editable and
  payable again; it never enters the queue. Retrying reuses the same order and
  advertisement, so no duplicate campaign is created.
- The bot claims one row atomically with a 15-minute lease, renews it while
  working, and reports per-destination results. Claims require the linked order
  to be `successful` (or no order at all for campaigns that predate payments).
- A failed attempt is requeued with exponential backoff while
  `attempts < max_attempts` (default 3). Exhausted submissions become `failed`
  and can be retried from the owner console.
- Expired leases are recovered automatically: the submission returns to
  `pending`, or becomes `failed` if no attempts remain.
- Only the bot result endpoint marks an advertisement `published`; submitting
  never does.
- Large campaigns are distributed in batches. The bot reports `deferred` after
  each batch; the submission stays `pending`, progress is preserved, and the
  next batch resumes with recipients who have not received the advert. Before
  every send, delivery records enforce a rolling 48-hour minimum spacing, a
  global hourly and daily send ceiling shared by every package, plus the
  recipient's daily and rolling seven-day limits.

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
- The bot distributes private ads to active group participants and to
  approved subscribers. Every private message tells the recipient to reply
  `STOP` to stop; `STOP` excludes a number immediately, including mid-batch.
  `DISTRIBUTION_RECIPIENTS` can still add a one-off number. Groups are posted
  to only when the owner authorized them.
- `advertisement_distributions` rows are written as each destination succeeds
  and are returned as `alreadySent` on a retry, so a failed attempt or service
  restart cannot send the same advertisement twice. Status views are never
  inferred from a successful send.
- Payment secrets are server-only. Paystack references are unique, the webhook
  signature is verified over the raw body, and every `charge.success` is
  re-verified with Paystack before an order is marked paid. Settlement is
  idempotent: duplicate callbacks/webhooks cannot create another order, queue
  row or campaign.
- The amount, currency and order metadata returned by Paystack must match the
  package snapshot stored on the order. A mismatch is recorded as a failed
  payment and never unlocks distribution.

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
| `PAYSTACK_SECRET_KEY` | Paystack secret key (server-only; use the test key in test mode) |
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
3. Set the main-application variables above. `WHATSAPP_SERVICE_SECRET` and
   `PAYSTACK_SECRET_KEY` are server-only. `WHATSAPP_SERVICE_URL` is no longer
   used.
4. Run `npm run db:migrate` once against Turso before the first deploy.
   Migration `006_paid_campaigns.sql` adds orders, payment attempts and
   first-contact tracking. Migration `007_smart_distribution.sql` adds recipient
   and group approval state, distribution settings, conversation/interests and
   discovery history, backfilling existing recipients and authorized groups as
   approved. Neither migration deletes or rewrites existing advertisements.
5. Configure R2 CORS to allow `PUT` from the exact site origin (including the
   custom domain, not only the `vercel.app` hostname).
6. In the Paystack dashboard, enable the webhook URL
   `https://<APP_URL>/api/payments/paystack/webhook` and select at least
   `charge.success` and `charge.failed`. The callback returns to
   `/app/payments/callback`; the webhook is the independent confirmation path.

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
| `POST /api/internal/submissions/:id/result` | service → app | Record `published`, `failed` or `deferred` plus destination results |
| `POST /api/internal/submissions/:id/sent` | service → app | Record a destination immediately; returned in `alreadySent` on retry |
| `POST /api/internal/submissions/:id/requeue` | service → app | Owner retry of a failed/cancelled submission |
| `GET /api/internal/whatsapp/audience?status=subscribed` | service → app | Approved, consented recipients for distribution |
| `GET /api/internal/whatsapp/audience?count=1` | service → app | Consent and approval counts for the owner console |
| `GET /api/internal/whatsapp/audience?approval=pending` | service → app | Pending/rejected recipient requests |
| `POST /api/internal/whatsapp/audience/opt-in` | service → app | Store voluntary opt-in; approve automatically only when Auto Approve is on |
| `POST /api/internal/whatsapp/audience/approve` | owner console → app | Approve or reject an individual request |
| `POST /api/internal/whatsapp/audience/opt-out` | service → app | Store STOP/unsubscribe |
| `POST /api/internal/whatsapp/audience/welcome` | service → app | Mark the welcome message as sent (never repeats) |
| `GET/POST /api/internal/whatsapp/settings` | owner console → app | Auto Approve, per-recipient limits, spacing and global send ceilings |
| `POST /api/internal/whatsapp/distribution/eligibility` | service → app | Frequency gate for candidate recipients before a promotional send |
| `POST /api/internal/whatsapp/conversation` | service → app | Read/update persistent conversation state and interests |
| `POST /api/internal/whatsapp/discover` | service → app | Category/search discovery, limited to eligible advertisements |
| `POST /api/internal/whatsapp/discover/record` | service → app | Remember an advertisement shown during discovery |
| `POST /api/internal/whatsapp/contacts` | service → app | Check (`{phone}`) or mark (`{phone, mark:true, messageId}`) the individual first-contact introduction |
| `GET /api/internal/whatsapp/groups` | service → app | Discovered groups (`?authorized=1` for distribution) |
| `POST /api/internal/whatsapp/groups/sync` | service → app | Upsert groups; Auto Approve applies only when WhatsApp permissions allow posting |
| `POST /api/internal/whatsapp/groups/authorize` | owner console → app | Owner authorizes/revokes a discovered group; a rejection is sticky |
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

Verified locally against isolated databases with a stub Paystack API and a
real Next server:

- 36 smart-distribution checks: Auto Approve on/off, pending recipient
  exclusion and approval, promotion-friendly group approval, sticky group
  rejection, persistent conversation/interests, category discovery (maximum
  three, no repeats), unapproved discovery block, one/day and three/rolling-week
  limits, same-advert prevention, deferred batch persistence/resume, cumulative
  progress and final activation.
- 22 payment checks: verified success activates exactly one campaign, repeat
  verification and duplicate webhooks remain idempotent, invalid webhook
  signatures are rejected, failed payment never queues, retry reuses the
  advertisement, both attempts are preserved, and amount mismatch never
  activates.
- 28 bot checks and 12 owner-console checks cover the welcome/returning flow,
  interest persistence, discovery, fallback cooldown, STOP, pending notice,
  first-contact introduction, batch sizing, target completion, duplicate
  avoidance, frequency skip, deferred resumption, console login and setting
  persistence. Package SVGs are present in the rendered homepage.

Real Paystack charges, real WhatsApp delivery and read receipts require
production/test credentials and a paired account; they were not sent during
development.

## Operational notes

- A WhatsApp disconnection does not delete a submission. The bot waits for the
  connection, renews its lease, and reports a retryable failure if the wait
  expires; the queue then retries it.
- `published` means at least one destination accepted the advertisement. The
  per-destination summary records every failure.
- Package reach figures are targets, not guaranteed views. The dashboard reports
  unique recipients actually messaged, confirmed deliveries and read receipts;
  a shortfall is recorded rather than inventing reach. WhatsApp does not expose
  a reliable view count for direct messages. `deferred` batches show interim
  progress and only become `published` when distribution completes.
- Recipients approved before migration `007` remain approved; new opt-ins are
  pending when Auto Approve is off. Advertisement categories drive WhatsApp
  discovery and can be changed before payment. Existing advertisements without
  a category are treated as General Products & Services.
- Advertisements submitted before migration `006` have no order. They remain
  eligible (grandfathered) and display as a legacy campaign without a payment
  record; new campaigns always require a verified payment.
- The WhatsApp session lives on the Railway volume. Without a volume, a redeploy
  requires a new QR scan.
- Legacy campaign tables from the earlier self-service design are no longer
  read or written by the application. The platform audience and authorized
  groups live in `whatsapp_audience` and `whatsapp_broadcast_groups`
  (migration `005_whatsapp_audience.sql`).
