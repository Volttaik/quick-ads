# Quick Ads WhatsApp Ad Service

Standalone Node.js service that connects to WhatsApp through Baileys and
distributes authorized Quick Ads campaigns to consented recipients, approved
groups and Status.

The service never connects to the database directly. It reads campaigns and
reports delivery through HMAC-signed endpoints on the main Quick Ads app, which
remains the source of truth for users, advertisements and campaign ownership.

## Requirements

- Node.js 20+
- A WhatsApp account for the linked device
- The main Quick Ads app deployed and reachable
- The same `WHATSAPP_SERVICE_SECRET` on both systems

## Setup

```bash
npm install
cp .env.example .env
# set QUICK_ADS_API_URL and WHATSAPP_SERVICE_SECRET
npm start
```

Health check: `GET /health`.

Sign in to Quick Ads as the operator and open `/app/operator` (restricted to
`QUICK_ADS_OPERATOR_EMAILS`). Scan the QR code from WhatsApp → Linked devices,
or request a pairing code and enter it under **Link with phone number**.

## Environment

| Variable | Purpose |
| --- | --- |
| `QUICK_ADS_API_URL` | Base URL of the Quick Ads app |
| `WHATSAPP_SERVICE_SECRET` | Shared HMAC secret (24+ characters) |
| `PORT` | HTTP port (Railway injects this) |
| `WHATSAPP_DATA_DIR` | Persistent Baileys auth and outbound index |
| `LOG_LEVEL`, `BAILEYS_LOG_LEVEL` | Logging |
| `CAMPAIGN_CONCURRENCY` | Parallel destination workers |
| `CAMPAIGN_MAX_RETRIES` | Retry limit for temporary failures |
| `MESSAGE_DELAY_MS` | Delay between sends |
| `RECOVERY_POLL_MS` | Queue recovery poll interval |

## Railway

Use this directory as the service root. `railway.json` configures Nixpacks,
`npm start`, and the `/health` check.

Attach a persistent volume and set `WHATSAPP_DATA_DIR` to its mount path
(for example `/data`). Without it, the linked-device session is lost on
redeploy and a new QR scan is required. Run a single replica: one WhatsApp
session per service.

## Behavior

- Two linked-device methods over the same Baileys socket: QR and phone pairing
  code. Credentials persist in `WHATSAPP_DATA_DIR` and reconnect automatically.
- Queue-based distribution with controlled concurrency, retries, exponential
  backoff, rate limiting, and duplicate-send prevention.
- Campaigns can be started, paused, resumed, cancelled, and recovered after a
  restart through the `runnable` endpoint.
- Sends text, images, videos, contact cards, group invitation links, and Status
  content where the account and platform support it.
- Only opted-in recipients and approved groups that allow promotions are
  eligible. Group membership is never treated as private-message consent.
- A destination is marked `sent` only after the send call succeeds, and
  `delivered` only when Baileys emits a delivery receipt.
- Restricted, expired, or unauthorized groups are reported, never bypassed.

## Checks

```bash
npm run check
```
