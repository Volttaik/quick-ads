# Quick Ads

Advertisement management and distribution for small businesses. Users create
advertisements with images or video, choose consented WhatsApp recipients and
approved groups, and monitor distribution from the dashboard. The independent
WhatsApp Ad Service performs the actual sending through Baileys.

## Architecture

```
Browser
  └── Next.js app (App Router, Vercel)
        ├── Turso Cloud (users, ads, campaigns, recipients, groups, logs)
        ├── Cloudflare R2 (advertisement media, avatars)
        ├── Resend (transactional email)
        └── HMAC-signed internal API
              └── WhatsApp Ad Service (Node.js + Baileys, Railway)
                    ├── QR or phone-pairing linked-device session
                    ├── queue, retries, rate limiting, delivery receipts
                    └── WhatsApp recipients, groups and Status
```

- `quick-ads/` — Next.js application, API routes and dashboard.
- `quick-ads/whatsapp-service/` — standalone service. It never writes to the
  database directly; all reads and writes go through signed internal endpoints.
- `quick-ads/db/migrations/` — versioned SQL migrations, applied by
  `src/lib/db/client.ts` on first use and by `npm run db:migrate` in CI/deploys.

### Security model

- Passwords use bcrypt (cost 12). Sessions are random 32-byte tokens; only their
  SHA-256 hash is stored and the raw token lives in an httpOnly cookie.
- Every dashboard API checks the session and scopes queries by `owner_id`.
- `/app/*` is protected server-side in `app/app/layout.tsx`.
- Internal endpoints require an HMAC-SHA256 signature over
  `timestamp.method.path.body` with a 5-minute clock window.
- R2 uploads use short-lived presigned PUT URLs with content-type and size
  validation. Media keys are namespaced per user.
- Campaign creation only accepts opted-in recipients and joined, approved
  groups that permit promotions. Distribution never treats group membership as
  private-message consent.

## Local development

Requirements: Node.js 20+.

```bash
cd quick-ads
npm install
cp .env.example .env.local
npm run dev
```

Without `TURSO_DATABASE_URL`, development uses a local SQLite file at
`.data/quick-ads.db` and applies migrations automatically. With Turso
configured, run migrations explicitly when deploying:

```bash
npm run db:migrate
```

The WhatsApp Ad Service needs its own process and environment:

```bash
cd quick-ads/whatsapp-service
npm install
cp .env.example .env
# set QUICK_ADS_API_URL and the same WHATSAPP_SERVICE_SECRET
npm start
```

Set `WHATSAPP_SERVICE_URL` and `WHATSAPP_SERVICE_SECRET` in the main app too.
Then sign in as the operator and open **`/app/operator`** (never linked from
the customer dashboard). Scan the QR code from WhatsApp → Linked devices, or
request a pairing code and enter it under **Link with phone number**. The
credentials stay on the Railway volume; the console only shows the QR or
pairing code to an allowlisted operator.

## Environment variables

Main application — see [`.env.example`](./.env.example):

| Variable | Purpose |
| --- | --- |
| `APP_URL` | Public app URL used in emails and links |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Turso database |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | R2 storage |
| `R2_PUBLIC_URL` | Optional public media domain |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Transactional email |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | Support address on the Help page |
| `QUICK_ADS_OPERATOR_EMAILS` | Comma-separated operator accounts for `/app/operator` |
| `WHATSAPP_SERVICE_URL` | Railway service base URL |
| `WHATSAPP_SERVICE_SECRET` | Shared HMAC secret (24+ chars) |

WhatsApp service — see [`whatsapp-service/.env.example`](./whatsapp-service/.env.example):

| Variable | Purpose |
| --- | --- |
| `QUICK_ADS_API_URL` | Next.js app base URL |
| `WHATSAPP_SERVICE_SECRET` | Shared HMAC secret |
| `WHATSAPP_DATA_DIR` | Persistent directory for session and outbound index |
| `PORT`, `LOG_LEVEL`, `BAILEYS_LOG_LEVEL` | Runtime and logging |
| `CAMPAIGN_CONCURRENCY`, `CAMPAIGN_MAX_RETRIES`, `MESSAGE_DELAY_MS`, `RECOVERY_POLL_MS` | Distribution engine |

## Deployment

### Vercel (main application)

1. Import the repository and set the project root to `quick-ads`.
2. Build command: `npm run build`. Output is detected automatically.
3. Add every variable from `.env.example` as a Production/Preview environment
   variable. `WHATSAPP_SERVICE_SECRET`, `WHATSAPP_SERVICE_URL` and
   `QUICK_ADS_OPERATOR_EMAILS` are server-only.
4. Run `npm run db:migrate` against the Turso database once before the first
   deploy (or from CI). The app also applies pending migrations on first use.
5. Configure a CORS rule on the R2 bucket allowing `PUT` from the Vercel domain
   so browser uploads succeed.

### Railway (WhatsApp Ad Service)

1. Create a service from this repository with root directory
   `quick-ads/whatsapp-service`. `railway.json` uses Nixpacks and `npm start`.
2. Add a persistent volume mounted at `/data` and set `WHATSAPP_DATA_DIR=/data`.
   This keeps the linked-device session across redeploys/restarts, so a new QR
   scan is not required while the session remains valid.
3. Set `QUICK_ADS_API_URL`, `WHATSAPP_SERVICE_SECRET` (same value as Vercel) and
   the optional processing variables. Railway injects `PORT`.
4. Health check path `/health` is configured in `railway.json`. Copy the public
   domain into `WHATSAPP_SERVICE_URL` on Vercel.
5. Deploy, then sign in as the operator, open `/app/operator`, and scan the QR
   code or use a pairing code once.

## Internal API contract

All routes require `x-quickads-timestamp` and `x-quickads-signature`.
Signatures cover `timestamp.METHOD.path.rawBody`.

| Route | Direction | Purpose |
| --- | --- | --- |
| `GET /api/internal/campaigns/:id` | service → app | Campaign snapshot, ad, media URL, eligible destinations |
| `GET /api/internal/campaigns/runnable` | service → app | Campaigns to recover after a restart |
| `POST /api/internal/distribution` | service → app | `processing`, `sent`, `delivered`, `failed`, `skipped` events |
| `PATCH /api/internal/groups/:id` | service → app | Group join result, membership and restrictions |
| `GET /connection` | app → service | Connection status and QR |
| `POST /connection/pairing-code` | app → service | Request a phone pairing code |
| `POST /connection/restart` | app → service | Regenerate QR or clear the saved session |
| `POST /campaigns/start` | app → service | Start distribution |
| `POST /campaigns/:id/pause` | app → service | Pause |
| `POST /campaigns/:id/resume` | app → service | Resume |
| `POST /campaigns/:id/cancel` | app → service | Cancel |
| `GET /health` | Railway | Health check |

The main application is the source of truth for ownership, advertisements,
campaigns and destinations. Delivery is only recorded when Baileys emits a
receipt; a successful send call alone marks a destination as `sent`.

## Testing

```bash
cd quick-ads
npm run typecheck
npm run build
cd whatsapp-service && npm run check
```

Manual end-to-end checklist: register → create advertisement → upload media →
publish → add consented recipient (or import an authorized list) / approved
group → create campaign → start → watch status in Ad Service → verify
delivered/failed counts in the dashboard.

The contact directory supports search, consent filtering, pagination, CSV-style
import with duplicate detection, unsubscribe and removal. Imported rows without
explicit consent are stored as pending and can never be messaged.

## Operational notes

- WhatsApp media is fetched from R2 through the signed `/api/internal/campaigns/:id`
  media URL (public bucket URL or presigned R2 URL), not from the browser.
- Campaigns can be paused, resumed and cancelled. Individual destination
  failures do not abort the campaign; permanent errors are not retried.
- "Delivered" requires a Baileys receipt. Services without receipt support
  remain `sent`.
- Group joining uses the official invite API. Restricted, expired or
  non-promotional groups are recorded as skipped and never bypassed.
