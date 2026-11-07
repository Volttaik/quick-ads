# Quick Ads

Quick Ads is a **paid SMS advertising platform**. Advertisers create an
advertisement, choose a one-off campaign package and pay through Paystack. Only
a server-verified payment makes the advertisement eligible for SMS distribution
to consented recipients.

Packages (one payment per campaign, never a subscription):

| Package | Price | Reach target | Window |
| --- | --- | --- | --- |
| Small Campaign | ₦2,000 | 100+ | 7 days |
| Medium Campaign | ₦5,000 | 500+ | 14 days |
| Mega Campaign | ₦10,000 | 1,000+ | 30 days |

Prices are unchanged from the previous catalogue. SMS cost is calculated per
page from the provider response and reported alongside the selling price so the
margin is visible.

## Architecture

```
Advertiser browser
  └── Next.js application (App Router, Vercel)
        ├── accounts, SMS advertisement submission and package selection
        ├── Paystack checkout + server-verified webhook/callback
        ├── Turso Cloud (users, ads, orders, payments, submissions, SMS messages)
        ├── Cloudflare R2 (optional creative images)
        ├── BulkSMS Nigeria v2 client (server-only API key)
        └── protected SMS worker + delivery webhook

Vercel Cron (every minute)
  └── POST/GET /api/cron/sms
        ├── claims a bounded batch from the durable sms_messages queue
        ├── sends through BulkSMS Nigeria
        ├── applies retries with backoff and idempotency
        └── polls delivery reports as a webhook fallback
```

- One database. There is no separate messaging database or service.
- The provider integration is isolated in `src/lib/sms/` (`bulksms.ts`,
  `provider.ts`, `phone.ts`, `segments.ts`), so another SMS provider can be
  added without changing campaigns, payments or reporting.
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

- The browser only writes advertisements, optional media and an unpaid order.
  The queue row is inserted **after** Paystack verification, not when the form
  is submitted.
- A failed, abandoned or cancelled checkout leaves the advertisement editable
  and payable again; retrying reuses the same order and advertisement.
- The worker claims a small batch per run, paced by the remaining target and the
  purchased window. Each campaign day is capped by `daily_delivery_allowance`.
- A failed message is retried with exponential backoff while `attempts <
  max_attempts`. A restart cannot duplicate a send: one row exists per
  `(submission_id, phone)` and the row is atomically moved `queued → submitting`
  before the provider call.
- A message left `submitting` by a crashed process is marked failed rather than
  retried, because the provider may already have accepted it.
- A campaign stops honestly when the reach target is met, the purchased window
  ends, no eligible recipients remain, or the actual provider cost reaches the
  amount paid. It never reports provider acceptance as delivery.

## SMS eligibility

A contact is messageable only when **all** of the following hold:

- `sms_contacts.consent_status = 'subscribed'` (explicit opt-in, never assumed
  from possession of a number);
- `approval_status = 'approved'` (owner decision);
- `dnd_status <> 'registered'`;
- the number is not in `sms_suppressions` (STOP, DND, complaint, manual);
- it has not received a campaign message inside the configured spacing window;
- it is within the daily and weekly per-recipient advertisement limits;
- the global hourly and daily send ceilings still have capacity.

Sending to a number once is never treated as permission to send again. STOP is
durable in `sms_suppressions` even if the contact row is later removed.

Nigerian numbers are normalized to `234XXXXXXXXXX` (international digits) before
storage or provider submission. Invalid, duplicate, missing and unsupported
numbers are rejected without inventing a value.

## SMS formatting and pricing

- GSM-7 and Unicode detection happens before sending.
- GSM-7: 160 characters for one page, 153 per page after that. Extension
  characters count as two.
- Unicode: 70 characters for one page, 67 per page after that.
- Non-GSM text (for example emoji) is sent with `unicode: true` rather than
  being silently stripped or truncated.
- The exact page count, provider cost, selling price and estimated margin are
  shown before payment and stored on the order
  (`price_per_page_kobo`, `estimated_pages`, `estimated_cost_kobo`).

## Security model

- Passwords use bcrypt; sessions are random tokens stored as SHA-256 hashes in
  httpOnly cookies. Every dashboard query is scoped by `owner_id`.
- `/app/*` is protected server-side in `app/app/layout.tsx`.
- Paystack references are unique, the webhook signature is verified over the raw
  body, and every `charge.success` is re-verified with Paystack before an order
  is marked paid. Settlement is idempotent.
- The BulkSMS API key is server-only and never returned to a browser.
- The worker is protected by `CRON_SECRET`; the provider webhook is protected by
  a long random secret in its callback URL (the provider does not sign
  webhooks), compared in constant time.
- The delivery webhook is idempotent via `sms_delivery_events`.
- Advertisers never see raw recipient numbers; campaign reports mask them.
- Contact management and provider diagnostics are limited to emails listed in
  `ADMIN_EMAILS`.
- R2 uploads use short-lived presigned PUT URLs with type and size validation.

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

Sending real SMS requires a BulkSMS Nigeria token, an approved sender ID and
credit. Use the sandbox base URL while integrating:

```bash
BULKSMS_BASE_URL=https://www.bulksmsnigeria.com/api/sandbox/v2
```

The worker can be triggered locally after setting `CRON_SECRET`:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/sms
```

## Environment variables

| Variable | Purpose |
| --- | --- |
| `APP_URL` | Public website URL used in emails, links and the webhook callback |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Turso database |
| `R2_*` | Optional creative image storage |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Transactional email |
| `PAYSTACK_SECRET_KEY` | Paystack secret key (server-only) |
| `BULKSMS_API_KEY` | BulkSMS Nigeria API token (server-only) |
| `BULKSMS_SENDER_ID` | Approved sender ID (max 11 characters) |
| `BULKSMS_WEBHOOK_SECRET` | Secret in the delivery callback URL |
| `CRON_SECRET` | Bearer token for the SMS worker |
| `SMS_COST_PER_PAGE_KOBO` | Estimated provider cost per page for margin display |
| `ADMIN_EMAILS` | Owner-only contact management and diagnostics |

## Deployment

### Vercel (website + worker)

1. Import this repository with the root directory set to the repository root.
2. Build command `npm run build`.
3. Set the variables above. `BULKSMS_API_KEY`, `PAYSTACK_SECRET_KEY`,
   `BULKSMS_WEBHOOK_SECRET` and `CRON_SECRET` are server-only.
4. Run `npm run db:migrate` once against Turso before the first deploy.
5. `vercel.json` registers `/api/cron/sms` every minute. Vercel sends the cron
   request with `Authorization: Bearer $CRON_SECRET` when `CRON_SECRET` is set.
   On plans that do not allow per-minute cron, call the same route from an
   external scheduler with the same bearer token.
6. In the Paystack dashboard, enable
   `https://<APP_URL>/api/payments/paystack/webhook` for `charge.success` and
   `charge.failed`.
7. In the BulkSMS Nigeria dashboard, register the approved sender ID and paste
   the API token into the deployment environment. No callback URL needs to be
   configured there: every send passes
   `callback_url=https://<APP_URL>/api/webhooks/bulksms?secret=<BULKSMS_WEBHOOK_SECRET>`.

### Database migration

Migration `014_sms_distribution.sql` is in-place and non-destructive to business
records. It copies existing phone numbers and consent state into `sms_contacts`,
copies historic per-recipient delivery rows into `sms_messages`, records STOP
suppressions, gives paid orders an SMS pricing snapshot, and only then drops the
inactive WhatsApp tables. Customer accounts, advertisements, orders, payments
and campaign history are preserved.

## Testing

```bash
npm run typecheck
npm run build
```

Provider and delivery testing requires real credentials. Before a production
rollout:

1. `GET /api/admin/sms` (as an `ADMIN_EMAILS` user) confirms the configured
   provider, balance and approved sender IDs.
2. Send one message to an authorized test number and confirm the returned
   `message_id`.
3. Trigger the worker once and confirm the message reaches `submitted`, then
   `delivered` after the webhook or report poll.
4. Send the same campaign twice and confirm the one-row-per-recipient constraint
   and the provider duplicate response prevent a second delivery.
5. Simulate a failed message and confirm backoff, then recovery.
6. Verify a small paid campaign and confirm the Paystack webhook unlocks exactly
   one queue row.
7. Confirm existing accounts, phone numbers and past campaigns still appear.

Do not run a large campaign during initial testing.

## Operational notes

- `published` means at least one message was submitted; delivery is reported
  separately and only from provider evidence.
- Package reach figures are targets, not guaranteed deliveries. Any shortfall is
  recorded rather than invented.
- If the webhook is missed, the worker polls `/api/v2/delivery-reports` for
  recent submitted message IDs.
- A campaign that exhausts its paid amount stops and records why. Its order
  status remains paid; the provider cost and page count are available in the
  report.
