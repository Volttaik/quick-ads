# Quick Ads WhatsApp service

Centrally operated WhatsApp distribution service for Quick Ads. It owns the
platform's WhatsApp connection, claims advertisement submissions from the main
application queue, distributes them, and reports the result. It also serves the
private owner console used to connect the account.

The advertiser website never exposes this service, its QR code, pairing code or
connection controls.

## What it does

1. Polls `POST /api/internal/submissions/claim` (HMAC-signed) for pending work.
2. Claims one submission atomically with a lease and renews it while processing.
3. Downloads the advertisement media once from the signed URL supplied by the
   website (public R2 URL or presigned private URL).
4. Sends to the platform owner's configured destinations:
   - `DISTRIBUTION_RECIPIENTS` — opted-in numbers/JIDs,
   - `DISTRIBUTION_GROUPS` — approved group JIDs,
   - WhatsApp Status when `PUBLISH_STATUS=true` (audience = configured recipients).
5. Reports each destination and the final `published`/`failed` result to
   `POST /api/internal/submissions/:id/result`.
6. Retries transient destination errors and lets the main application requeue
   failed submissions with backoff.

No destination is selected by an advertiser. Distribution configuration is
owned by the platform operator through Railway environment variables.

## Owner console

Open the Railway public domain in a browser:

- `GET /` — owner sign-in and console.
- `POST /owner/login` — password form; sets an httpOnly, SameSite=Strict cookie.
- `GET /owner/status` — connection snapshot (QR as a data URL), queue stats,
  worker status, recent errors.
- `POST /owner/restart` — restart the socket; `{ "clearSession": true }` also
  deletes the saved linked-device session.
- `POST /owner/pairing` — request a pairing code for an international number.
- `POST /owner/requeue` — retry a failed or cancelled submission.

The console is disabled unless `OWNER_PASSWORD` (12+ characters) is set. Set
`PUBLIC_URL=https://…` so session cookies are marked `Secure`. Login attempts
are rate-limited and logout revokes the current token.

## Environment

```bash
QUICK_ADS_API_URL=https://your-quick-ads-app.example
WHATSAPP_SERVICE_SECRET=shared-secret-at-least-24-characters
OWNER_PASSWORD=a-long-owner-password
PUBLIC_URL=https://your-service.up.railway.app

WHATSAPP_DATA_DIR=/data
PORT=3001

DISTRIBUTION_RECIPIENTS=2348012345678,2348098765432
DISTRIBUTION_GROUPS=120363000000000000@g.us
PUBLISH_STATUS=true
INCLUDE_CONTACT_CARD=true

POLL_INTERVAL_MS=15000
SUBMISSION_MAX_RETRIES=3
MESSAGE_DELAY_MS=2500
LOG_LEVEL=info
```

`WHATSAPP_SERVICE_SECRET` must exactly match the Vercel value. `QUICK_ADS_API_URL`
must include the protocol. Railway injects `PORT`; do not hard-code it in the
public URL.

## Railway

- Root directory: `quick-ads/whatsapp-service`
- Build: Nixpacks (see `railway.json`)
- Start: `npm start`
- Health check: `/health`
- Volume: mount at `/data`, set `WHATSAPP_DATA_DIR=/data`

The session is stored under `WHATSAPP_DATA_DIR/auth`; keep it on a persistent
volume or a redeploy will require a new QR scan.

## Testing

```bash
npm run check
```

Full distribution requires a paired WhatsApp account. The queue, media-once,
result-reporting and owner-console paths can be tested with fakes as described
in the main repository README.
