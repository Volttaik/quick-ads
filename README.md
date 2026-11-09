# Quick Ads

Quick Ads is a **paid advertising platform**. Advertisers create an
advertisement with an image, choose a one-off package and pay through Paystack.
Only a server-verified payment makes the campaign eligible for distribution to
eligible recipients by text message through telecom services in Nigeria.

Every advertisement also has a **public landing page** at
`<APP_URL>/ad/<handle>/<slug>`. The SMS is a short personal introduction from
the advertiser with a link to that page; the page carries the image, full
description and contact actions. Recipients never need an account.

Packages (one payment per campaign, never a subscription):

| Package | Price | Reach target |
| --- | --- | --- |
| Starter | ₦2,000 | 100 |
| Basic | ₦4,000 | 200 |
| Standard | ₦6,000 | 300 |
| Growth | ₦8,000 | 400 |
| Plus | ₦10,000 | 500 |
| Advanced | ₦12,000 | 600 |
| Professional | ₦14,000 | 700 |
| Business | ₦16,000 | 800 |
| Premium | ₦18,000 | 900 |
| Enterprise | ₦20,000 | 1,000 |

Every package is ₦2,000 per 100 messages, derived in `src/lib/packages.ts`. The
price is written onto the order when checkout starts, and payment verification
compares Paystack's amount with that stored amount, so the browser can never set
the price. Orders that already completed keep the amount they were charged; an
unpaid order is repriced from the live catalogue before it can be paid. The
internal SMS page cost is never shown to advertisers.

## Architecture

```
Advertiser browser
  └── Next.js application (App Router, Vercel)
        ├── accounts, advertisement creation, packages and public pages
        ├── Paystack checkout + server-verified webhook/callback
        ├── Turso Cloud (users, ads, orders, payments, submissions, SMS, views)
        ├── Cloudflare R2 (advertisement images)
        ├── SMS provider client (server-only API key)
        └── protected dispatch worker + delivery webhook

Public visitor
  └── /a/<advertisement-id>   (no login)
        ├── image, business name, description, contact actions
        ├── page-view counting (one per visitor per day)
        └── /api/ads/<id>/click?to=call|whatsapp|website|…
```

- One database. There is no separate messaging database or service.
- Provider integration is isolated in `src/lib/sms/` (`bulksms.ts`,
  `provider.ts`, `phone.ts`, `segments.ts`). Campaign logic depends on
  `src/lib/sms/provider.ts`, not on a specific vendor.
- `db/migrations/` — versioned SQL applied automatically on first use and by
  `npm run db:migrate`.

### Campaign lifecycle

```
draft ──choose package──> awaiting_payment ──verified payment──> pending
                                                                    │
                                                              worker ▼
                                                 processing (bounded batches)
                                                                    │
                                       ┌────────────────────────────┼──────────────────┐
                                       ▼                            ▼                  ▼
                                  published                    failed             expired
```

- The browser writes the advertisement, optional media and an unpaid order.
  The queue row is inserted **after** Paystack verification.
- A failed or abandoned checkout leaves the advertisement editable and payable
  again; retrying reuses the same order and advertisement.
- Pausing stops future batches without deleting anything. Resume continues from
  the remaining eligible recipients; already processed numbers are never resent.
- Delete stops delivery and hides the advertisement. Paid campaigns are
  deactivated rather than erased: orders, verified payments, message rows and
  campaign events are retained for audit.
- `published` means at least one message was accepted by the provider. Delivery
  is reported separately and only from provider evidence.

## Batching and reliability

- Delivery is immediate. A verified payment creates the queue row and submits
  the **first batch of up to 100 recipients inside the same request**; the
  campaign is never scheduled for a later date.
- Each campaign then receives **one batch of at most 100 recipients every 60
  seconds** (`src/lib/sms/batch-worker.ts`, `SMS_BATCH_SIZE` and
  `SMS_BATCH_INTERVAL_MS`). The batch counter, the last batch time and the next
  batch window (`advertisement_submissions.available_at`) are persisted, so
  progress survives a terminated function or a deployment restart.
- The worker triggers itself: `/api/worker/sms` processes one bounded batch per
  due campaign and schedules its successor with Next's `after()` for the rest
  of the 60-second window. **No new cron job is required.** If the platform
  drops a scheduled successor, the existing daily recovery call to
  `/api/cron/sms` resumes the campaign from Turso without resending anything.
- Campaigns are independent and fair: due campaigns are claimed oldest-window
  first, each claim is an atomic conditional UPDATE, and a campaign cannot take
  another campaign's batch slot. A duplicate worker invocation finds the lease
  taken and exits without sending.
- A recipient row is atomically moved `queued → submitting` before the provider
  call, so two workers cannot process the same recipient. `sms_messages` also
  enforces one row per `(submission_id, phone)`.
- One row per `(submission_id, phone)` in `sms_messages` is the duplicate guard.
  A row is atomically moved `queued → submitting` before the provider call, so
  two workers cannot process the same recipient.
- Temporary failures (HTTP 429, 5xx) retry with exponential backoff up to
  `max_attempts`. Permanently invalid numbers fail and are not retried.
- **Acceptance is never guessed.** A request that ends without a provider
  response (timeout, connection reset) is parked as `unknown`, not retried — the
  provider may already have accepted it. The same applies to a row left
  `submitting` by a crashed process. Provider message ids are stored on every
  accepted send, and delivery reports update `submitted/accepted → delivered`
  only on provider evidence, never on acceptance alone.
- The worker checks the provider wallet before claiming messages. A low balance
  leaves everything queued and reports `provider_balance_low`; the campaign
  resumes after a top-up.
- Progress survives function termination and deployment restarts because all
  queue state is in Turso.
- `vercel.json` keeps its single daily recovery call to `/api/cron/sms`; no
  additional cron job is introduced. Normal delivery is driven by the payment
  trigger and the self-chaining `/api/worker/sms` route, both protected by
  `CRON_SECRET`.

## Public advertisement pages

- `GET /a/<advertisement-id>` renders the advertisement for a logged-out
  visitor. It works independently of dashboard authentication.
- Only paid or queued campaigns are visible. Drafts, unpaid orders and deleted
  campaigns return 404.
- The image is served from `R2_PUBLIC_URL` when configured, otherwise through
  `/api/media/...`, which now allows public reads for creatives on live
  advertisements.
- Views are counted once per visitor per campaign per UTC day in
  `advertisement_views`. Contact buttons go through `/api/ads/<id>/click`, which
  records the click and redirects to the advertiser's phone, WhatsApp or site.
- Legacy `/t/<token>` links continue to redirect to the advertiser destination.

## SMS message

The message is deliberately short; the full advertisement lives on the landing
page. The advertiser name is always used when available:

```
<Business Name>: <advertiser copy> See our ad: <APP_URL>/a/<id>
```

- GSM-7 and Unicode detection happens before sending.
- GSM-7: 160 characters for one page, 153 per page after that. Extension
  characters count as two.
- Unicode: 70 characters for one page, 67 per page after that.
- The exact page count and the public link are shown in the preview before
  payment or submission. No advertising copy is silently truncated.
- Messages do not advertise a reply opt-out: the sender ID is one-way and
  replies are not delivered, so telling a recipient to reply STOP would be
  misleading. Opt-out state still comes from the suppression list, DND
  registration and contact consent, and every send re-checks it.
- The same number never receives an advertisement within 48 hours; two days is
  a hard floor enforced in code, not only a configurable setting.

## Recipient eligibility

A contact is messageable only when all of the following hold:

- consent is recorded (`require_consent` can relax this to "not unsubscribed";
  it is an owner setting, never a customer one);
- approval is not rejected (`require_approval` can require explicit approval);
- `dnd_status <> 'registered'`;
- the number is not in `sms_suppressions` (STOP, DND, complaint, manual);
- it has not received a campaign message inside the spacing window;
- it is within the daily and weekly per-recipient advertisement limits;
- the global hourly and daily ceilings still have capacity.

STOP remains durable in `sms_suppressions` even if the contact row is removed.
The existing directory (about 2,000+ numbers) is preserved; importing a number
never implies permission by itself.

## Paid-campaign credits and the platform reset

Migration `017_legacy_paid_credit_reset.sql` retired the advertisements and
payments that existed before the SMS relaunch:

- every old advertisement is archived and disappears from active dashboards,
  public pages and delivery queues;
- pending submissions are cancelled and queued messages are skipped;
- old orders and payments are preserved and stamped `legacy_cleared_at` for
  audit; pending checkouts are marked abandoned.

Each order that was `successful`, had a verified paid timestamp and at least one
successful payment received **one** `free_ad_standings` credit. The credit
snapshots the exact package, target reach and duration that was paid for.
Campaigns that had already delivered receive a credit too; unpaid orders receive
nothing. This is deliberately paid-only: no verified payment means no credit.

`GET /api/compensation` returns every unspent credit. The dashboard lists each
one with its package and recipient quantity, so a customer who bought two
packages can choose which replacement to create. A replacement is created
through `/app/create?standing=<id>` without another payment. Creating it
atomically marks the credit `redeemed` and links the replacement through
`advertisement_orders.free_ad_standing_id`. Original orders and payments are
never modified.

For any order created after the reset, credits are not issued automatically. A
manual claim still requires a paid campaign that never launched and exactly one
successful payment; ambiguous payment records are flagged for review.

## Security model

- Passwords use bcrypt; sessions are random tokens stored as SHA-256 hashes in
  httpOnly cookies. Every dashboard query is scoped by `owner_id`.
- `/app/*` is protected server-side in `app/app/layout.tsx`.
- Paystack references are unique, the webhook signature is verified over the raw
  body, and every `charge.success` is re-verified with Paystack before an order
  is marked paid. Settlement is idempotent.
- The SMS API key is server-only and never returned to a browser or public page.
- The worker is protected by `CRON_SECRET`; the provider webhook is protected by
  a long random secret in its callback URL, compared in constant time.
- The delivery webhook is idempotent via `sms_delivery_events`.
- Advertisers never see raw recipient numbers; campaign reports mask them.
- Public advertisement pages expose only the advertisement's own content and
  the advertiser's published contact details.
- R2 uploads use short-lived presigned PUT URLs with type and size validation.
- Contact management and provider diagnostics are limited to `ADMIN_EMAILS`.

## Public advertisement pages and media

Every advertisement has a short, readable public address built from the
advertiser's handle and a slug generated from the advertisement title:

```text
https://quick-ads.quizmi.space/@mama-ada/ad/pepper-sauce-combo
```

- Handles and slugs are generated once and stored (`users.username`,
  `advertisements.slug`); editing an advertisement never changes its link.
- Migration `019_public_ad_links_and_media.sql` adds the columns, and its paired
  code migration backfills existing accounts and advertisements. Old
  `/a/<id>` links permanently redirect to the clean URL.
- One advertisement can carry up to 12 images and videos, in the advertiser's
  order. Images: JPEG, PNG or WebP up to 10 MB. Videos: MP4, MOV or WebM up to
  50 MB **per video** (not a combined limit).
- Uploads are presigned directly to Cloudflare R2. Before a creative is
  attached the server re-checks its size and real file signature, and uploads
  that are never attached to an advertisement are purged after 24 hours.
- The public page needs no account and exposes only promotional details;
  contact actions go through the tracked redirect route.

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

Sending real messages requires a provider API key, an approved sender ID and
credit. Use the sandbox base URL while integrating:

```bash
BULKSMS_BASE_URL=https://www.bulksmsnigeria.com/api/sandbox/v2
```

Trigger the worker locally:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/sms
```

## Environment variables

No WhatsApp or Baileys variable is required. Remove any bot URL, session
directory, bot token or WhatsApp authentication variable left in a deployment.

| Variable | Purpose |
| --- | --- |
| `APP_URL` | Public website URL used in advertisement links, emails and webhooks |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Turso database |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | Image storage |
| `R2_PUBLIC_URL` | Optional public R2 domain for fast landing-page images |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Transactional email |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | Support address on the Help page |
| `PAYSTACK_SECRET_KEY` | Paystack secret key (server-only) |
| `BULKSMS_API_KEY` | SMS provider API token (server-only) |
| `BULKSMS_SENDER_ID` | Approved sender ID (max 11 characters) |
| `BULKSMS_WEBHOOK_SECRET` | Secret in the delivery callback URL |
| `BULKSMS_BASE_URL`, `BULKSMS_GATEWAY`, `SMS_PROVIDER` | Optional provider overrides |
| `CRON_SECRET` | Bearer token for the dispatch worker |
| `QUICK_ADS_TRACKING_SECRET` | Signs public click links and view fingerprints |
| `SMS_COST_PER_PAGE_KOBO` | Internal page cost for the budget guard |
| `SMS_BATCH_DELAY_MS`, `SMS_MAX_BATCHES_PER_RUN` | Batch pacing controls |
| `ADMIN_EMAILS` | Owner-only contact management and diagnostics |

`SMS_SERVICE_SECRET` from the old WhatsApp integration is only read as a
fallback for `QUICK_ADS_TRACKING_SECRET` so already-shared links keep working.
Set `QUICK_ADS_TRACKING_SECRET`, then remove `SMS_SERVICE_SECRET`.

## Deployment

1. Import the repository with the root directory set to `quick-ads`.
2. Build command `npm run build`.
3. Set the variables above. `BULKSMS_API_KEY`, `PAYSTACK_SECRET_KEY`,
   `BULKSMS_WEBHOOK_SECRET`, `CRON_SECRET` and `QUICK_ADS_TRACKING_SECRET` are
   server-only.
4. Run `npm run db:migrate` once against Turso before the first deploy.
5. Confirm the Vercel project has a single daily cron for `/api/cron/sms`
   (`vercel.json`). Vercel sends `Authorization: Bearer $CRON_SECRET`.
6. In Paystack, enable `https://<APP_URL>/api/payments/paystack/webhook` for
   `charge.success` and `charge.failed`.
7. In the provider dashboard, register the approved sender ID and paste the API
   token into the deployment environment. The callback URL is passed on every
   send: `https://<APP_URL>/api/webhooks/bulksms?secret=<BULKSMS_WEBHOOK_SECRET>`.

### Database migrations

`014_sms_distribution.sql` copied the WhatsApp-era numbers and history into
`sms_contacts` / `sms_messages` and then dropped the inactive tables.
`016_landing_pages_and_compensation.sql` adds the advertiser name, public page
views and the credit ledger. `017_legacy_paid_credit_reset.sql` is the one-time
paid-campaign reset described above: it archives old advertisements, stops their
queues and issues credits. It keeps the financial/delivery rows for audit and
does not touch anything created after the migration runs.

## Testing

```bash
npm run typecheck
npm run build
```

Before a production rollout:

1. `GET /api/admin/sms` (as an `ADMIN_EMAILS` user) confirms the provider,
   balance and approved sender IDs.
2. Send one message to an authorized test number and confirm the returned
   message id.
3. Trigger the worker once and confirm the message reaches `submitted`, then
   `delivered` after the webhook or report poll.
4. Confirm a second run does not resend an already processed recipient.
5. Create a small campaign, open its `/a/<id>` page while logged out, and verify
   the image, business details and contact actions.
6. Pause and resume the campaign; confirm no successful message is resent and
   the remaining queue continues.
7. Claim a Free Ad Standing as an eligible customer, create the replacement and
   confirm it submits without another payment. Claim again and confirm it is
   refused. Confirm the original payment and order are unchanged.

Do not run a large campaign during initial testing.

## Operational notes

- Package reach figures are targets, not guaranteed deliveries. Any shortfall is
  recorded rather than invented.
- If the delivery webhook is missed, the worker polls the provider's delivery
  reports for recent submitted message ids.
- A campaign that exhausts its paid amount stops and records why. Its order
  status remains paid.
