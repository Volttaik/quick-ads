const styles = `
  :root { color-scheme: light; --orange:#f2661b; --ink:#18181b; --muted:#71717a; --line:#e4e4e7; --bg:#fafafa; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif; }
  header { background:#fff; border-bottom:1px solid var(--line); padding:16px 24px; display:flex; align-items:center; gap:12px; }
  header strong { color:var(--orange); font-size:18px; letter-spacing:-.02em; }
  header span { color:var(--muted); font-size:13px; margin-left:auto; }
  main { max-width:1040px; margin:0 auto; padding:24px; display:grid; gap:18px; }
  .card { background:#fff; border:1px solid var(--line); border-radius:14px; padding:20px; }
  h1 { font-size:22px; margin:0 0 4px; letter-spacing:-.02em; }
  h2 { font-size:15px; margin:0 0 14px; }
  p { margin:6px 0; }
  .muted { color:var(--muted); font-size:13px; }
  .row { display:flex; gap:16px; flex-wrap:wrap; align-items:flex-start; }
  .grow { flex:1; min-width:240px; }
  .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(130px,1fr)); gap:12px; }
  .stat { border-left:2px solid #fdba74; padding-left:12px; }
  .stat b { display:block; font-size:24px; letter-spacing:-.03em; }
  .pill { display:inline-block; border-radius:999px; padding:3px 10px; font-size:12px; font-weight:600; background:#f4f4f5; text-transform:capitalize; }
  .pill.connected,.pill.published,.pill.sent { background:#dcfce7; color:#166534; }
  .pill.qr,.pill.connecting,.pill.pending,.pill.processing { background:#fef3c7; color:#92400e; }
  .pill.error,.pill.failed,.pill.disconnected { background:#fee2e2; color:#991b1b; }
  button { border:1px solid var(--line); background:#fff; border-radius:8px; padding:9px 14px; font:inherit; cursor:pointer; }
  button.primary { background:var(--orange); border-color:var(--orange); color:#fff; font-weight:600; }
  button.danger { color:#b91c1c; border-color:#fecaca; }
  button:disabled { opacity:.55; cursor:not-allowed; }
  input { border:1px solid var(--line); border-radius:8px; padding:9px 12px; font:inherit; width:100%; }
  label { display:block; font-size:13px; color:var(--muted); margin-bottom:6px; }
  .qrbox { width:224px; height:224px; border:1px solid var(--line); border-radius:12px; display:grid; place-items:center; background:#fff; padding:8px; }
  .qrbox img { width:208px; height:208px; }
  .actions { display:flex; gap:8px; flex-wrap:wrap; margin-top:14px; }
  .error { color:#991b1b; background:#fef2f2; border:1px solid #fecaca; border-radius:8px; padding:10px 12px; font-size:13px; }
  .ok { color:#166534; background:#f0fdf4; border:1px solid #bbf7d0; border-radius:8px; padding:10px 12px; font-size:13px; }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th { text-align:left; color:var(--muted); font-weight:500; padding:8px 6px; border-bottom:1px solid var(--line); }
  td { padding:9px 6px; border-bottom:1px solid #f4f4f5; vertical-align:top; }
  code { font-size:12px; background:#f4f4f5; padding:2px 5px; border-radius:4px; }
  .login { max-width:380px; margin:90px auto; }
  .login .card { padding:26px; }
  @media (max-width:640px) { main { padding:14px; } .qrbox { width:100%; height:auto; aspect-ratio:1; } .qrbox img { width:100%; height:100%; } }
`;

export function loginPage({ error = '', configured = true } = {}) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Quick Ads WhatsApp service</title><style>${styles}</style></head>
<body>
<header><strong>quickads</strong><span>WhatsApp service · owner access</span></header>
<main class="login"><div class="card">
  <h1>Owner sign in</h1>
  <p class="muted">This console belongs to the centrally operated Quick Ads WhatsApp service. Customers never see it.</p>
  ${!configured ? '<p class="error">Set OWNER_PASSWORD on the Railway service to enable this console.</p>' : ''}
  ${error ? `<p class="error">${escapeHtml(error)}</p>` : ''}
  <form method="post" action="/owner/login" style="margin-top:18px">
    <label for="password">Owner password</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required ${configured ? '' : 'disabled'}>
    <div class="actions"><button class="primary" type="submit" ${configured ? '' : 'disabled'}>Sign in</button></div>
  </form>
</div></main>
</body></html>`;
}

export function dashboardPage({ publicUrl = '' } = {}) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Quick Ads WhatsApp service</title><style>${styles}</style></head>
<body>
<header><strong>quickads</strong><span>WhatsApp service · owner console</span></header>
<main>
  <div class="card">
    <div class="row">
      <div class="grow">
        <h1>Centrally operated WhatsApp service</h1>
        <p class="muted">Connect the Quick Ads WhatsApp account here. Advertisers submit advertisements on the website; this service claims and distributes them.</p>
        <div style="margin-top:12px"><span id="status" class="pill">loading</span> <span id="phone" class="muted"></span></div>
        <p id="last-error" class="error" style="display:none;margin-top:12px"></p>
        <div class="actions">
          <button id="restart" class="primary">Restart / new QR</button>
          <button id="reset" class="danger">Reset linked session</button>
          <button id="logout">Sign out</button>
        </div>
      </div>
      <div class="qrbox"><img id="qr" alt="WhatsApp QR code" style="display:none"><span id="qr-placeholder" class="muted" style="text-align:center">No QR right now.<br>Restart to request one.</span></div>
    </div>
  </div>

  <div class="card">
    <h2>Pair with a phone number</h2>
    <p class="muted">Enter the Quick Ads WhatsApp number in international format, then open WhatsApp → Linked devices → Link with phone number.</p>
    <div class="row" style="margin-top:12px">
      <div class="grow"><label for="phone-input">Phone number</label><input id="phone-input" placeholder="+2348000000000" inputmode="tel"></div>
      <div style="align-self:flex-end"><button id="pair" class="primary">Request pairing code</button></div>
    </div>
    <div id="pairing" class="ok" style="display:none;margin-top:14px"></div>
  </div>

  <div class="card">
    <h2>Queue health</h2>
    <div id="queue-error" class="error" style="display:none"></div>
    <div class="grid" id="queue-counts"></div>
    <p id="worker" class="muted" style="margin-top:12px"></p>
    <p id="current" class="muted"></p>
    <div style="overflow-x:auto;margin-top:12px"><table>
      <thead><tr><th>Submission</th><th>Status</th><th>Attempts</th><th>Submitted</th><th>Error</th><th></th></tr></thead>
      <tbody id="queue-rows"><tr><td colspan="6" class="muted">Loading…</td></tr></tbody>
    </table></div>
  </div>

  <div class="card">
    <h2>Recent service activity</h2>
    <div id="last-result" class="muted">No submission processed in this process yet.</div>
    <div id="errors" class="muted" style="margin-top:10px"></div>
  </div>
</main>
<script>
const publicUrl = ${JSON.stringify(publicUrl)};
const $ = (id) => document.getElementById(id);
let timer;

function pill(el, value) { el.textContent = value || 'unknown'; el.className = 'pill ' + String(value || '').toLowerCase(); }
function showError(id, message) { const el = $(id); el.textContent = message || ''; el.style.display = message ? 'block' : 'none'; }

async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { 'content-type': 'application/json', ...(options.headers || {}) } });
  if (response.status === 401) { location.href = '/'; throw new Error('Signed out'); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}

function queueRows(recent) {
  const body = $('queue-rows');
  body.textContent = '';
  if (!recent || recent.length === 0) {
    const tr = document.createElement('tr'); const td = document.createElement('td');
    td.colSpan = 6; td.className = 'muted'; td.textContent = 'No submissions yet.';
    tr.append(td); body.append(tr); return;
  }
  for (const item of recent) {
    const tr = document.createElement('tr');
    const title = document.createElement('td');
    title.textContent = item.title || item.id.slice(0, 8);
    const status = document.createElement('td');
    const badge = document.createElement('span'); pill(badge, item.status); status.append(badge);
    const attempts = document.createElement('td'); attempts.textContent = String(item.attempts || 0);
    const submitted = document.createElement('td'); submitted.textContent = item.submittedAt ? new Date(item.submittedAt).toLocaleString() : '';
    const error = document.createElement('td'); error.className = 'muted'; error.textContent = item.lastError || '';
    const action = document.createElement('td');
    if (['failed', 'cancelled'].includes(item.status)) {
      const button = document.createElement('button'); button.textContent = 'Retry';
      button.onclick = () => api('/owner/requeue', { method: 'POST', body: JSON.stringify({ id: item.id }) })
        .then(refresh).catch((e) => alert(e.message));
      action.append(button);
    }
    tr.append(title, status, attempts, submitted, error, action); body.append(tr);
  }
}

async function refresh() {
  try {
    const data = await api('/owner/status');
    const connection = data.connection || {};
    pill($('status'), connection.status);
    $('phone').textContent = connection.phoneNumber ? '+' + connection.phoneNumber : '';
    showError('last-error', connection.lastError || '');
    if (connection.qrDataUrl) {
      $('qr').src = connection.qrDataUrl; $('qr').style.display = 'block'; $('qr-placeholder').style.display = 'none';
    } else {
      $('qr').style.display = 'none'; $('qr-placeholder').style.display = 'block';
      $('qr-placeholder').textContent = connection.status === 'connected' ? 'Connected. No QR needed.' : 'No QR right now. Restart to request one.';
    }
    if (connection.pairingCode) {
      $('pairing').style.display = 'block';
      $('pairing').textContent = 'Pairing code ' + connection.pairingCode + (connection.pairingExpiresAt ? ' · expires ' + new Date(connection.pairingExpiresAt).toLocaleTimeString() : '');
    } else { $('pairing').style.display = 'none'; }

    const processor = data.processor || {};
    $('worker').textContent = 'Worker ' + (processor.workerId || '—') + ' · ' + (processor.destinationCount || 0) + ' configured destinations · ' + (processor.configured ? 'queue active' : 'destination configuration missing');
    $('current').textContent = processor.current ? 'Processing “' + processor.current.title + '” (' + processor.current.processed + '/' + processor.current.total + ')' : (processor.busy ? 'Processing…' : 'Idle');
    showError('queue-error', data.queueError || processor.lastError || '');

    const counts = (data.queue && data.queue.counts) || {};
    const grid = $('queue-counts'); grid.textContent = '';
    for (const [label, value] of [['Pending', counts.pending], ['Processing', counts.processing], ['Published', counts.published], ['Failed', counts.failed], ['Cancelled', counts.cancelled]]) {
      const div = document.createElement('div'); div.className = 'stat';
      const b = document.createElement('b'); b.textContent = String(value || 0);
      const span = document.createElement('span'); span.className = 'muted'; span.textContent = label;
      div.append(b, span); grid.append(div);
    }
    queueRows(data.queue && data.queue.recent);
    $('last-result').textContent = processor.lastResult
      ? processor.lastResult.title + ' · ' + processor.lastResult.outcome + ' · ' + processor.lastResult.sent + ' sent / ' + processor.lastResult.failed + ' failed at ' + new Date(processor.lastResult.at).toLocaleString()
      : 'No submission processed in this process yet.';
    $('errors').textContent = processor.recentErrors && processor.recentErrors.length
      ? 'Recent errors: ' + processor.recentErrors.slice(0, 3).map((item) => item.message).join(' · ')
      : 'No service errors recorded.';
  } catch (error) {
    showError('queue-error', error.message);
  }
}

$('restart').onclick = () => api('/owner/restart', { method: 'POST', body: JSON.stringify({ clearSession: false }) })
  .then(refresh).catch((e) => alert(e.message));
$('reset').onclick = () => {
  if (!confirm('Reset deletes the saved WhatsApp session. You will need to scan or pair again. Continue?')) return;
  api('/owner/restart', { method: 'POST', body: JSON.stringify({ clearSession: true }) }).then(refresh).catch((e) => alert(e.message));
};
$('pair').onclick = () => api('/owner/pairing', { method: 'POST', body: JSON.stringify({ phoneNumber: $('phone-input').value }) })
  .then(refresh).catch((e) => alert(e.message));
$('logout').onclick = () => fetch('/owner/logout', { method: 'POST' }).then(() => { location.href = '/'; });

refresh();
timer = setInterval(refresh, 8000);
window.addEventListener('beforeunload', () => clearInterval(timer));
</script>
</body></html>`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}
