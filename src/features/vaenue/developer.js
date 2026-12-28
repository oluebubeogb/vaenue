/**
 * Developer platform: hashed API keys with scopes, /api/v1 helpers, signed webhooks with
 * retry, and session APIs. Secrets are shown once at creation and stored only as SHA-256.
 */
const crypto = require('crypto');
const config = require('../../config');
const { q, one, many } = require('../../core/db');
const codes = require('../../lib/codes');
const { platformBase } = require('./venue-page');

const SCOPES = ['venues:read', 'venues:write', 'sessions:read', 'sessions:write', 'attendance:read', 'usage:read', 'webhooks:manage'];
const API_EVENTS = ['venue.created', 'session.created', 'session.ended', '*'];
const KEY_RE = /^vn_([a-z0-9]{8})_([A-Za-z0-9_-]{16,})$/;
const RATE_PER_MIN = Number(process.env.API_KEY_RATE_PER_MIN || 120);

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

async function audit(actorId, action, targetType, targetId, detail) {
  try { await require('./features').audit(actorId, action, targetType, targetId, detail); } catch (_) {}
}

/* ------------------------------------------------------------------ API keys */

function parseScopes(input, fallback) {
  const list = Array.isArray(input) ? input : (typeof input === 'string' && input ? input.split(/[\s,]+/) : []);
  const clean = [...new Set(list.map((s) => String(s).trim()).filter(Boolean))];
  if (!clean.length) return fallback || [];
  for (const s of clean) if (!SCOPES.includes(s) && s !== '*') { const e = new Error(`Unknown scope ${s}`); e.status = 400; throw e; }
  return clean;
}

async function createKey(userId, { name, scopes } = {}) {
  const label = String(name || '').trim().slice(0, 80);
  if (!label) { const e = new Error('Give the key a name'); e.status = 400; throw e; }
  const prefix = crypto.randomBytes(4).toString('hex');
  const secret = crypto.randomBytes(24).toString('base64url');
  const key = `vn_${prefix}_${secret}`;
  const scopeList = parseScopes(scopes, SCOPES.slice());
  const r = await q(
    'INSERT INTO api_keys (user_id, name, prefix, hash, scopes) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    [userId, label, prefix, sha256(key), scopeList.join(' ')]
  );
  await audit(userId, 'apikey.create', 'api_key', r.rows[0].id, { name: label, scopes: scopeList });
  return { id: r.rows[0].id, name: label, prefix, key, scopes: scopeList, createdAt: r.rows[0].created_at, notice: 'Copy this key now. It is shown once and cannot be recovered.' };
}

async function listKeys(userId) {
  const rows = await many('SELECT id, name, prefix, scopes, revoked_at, last_used_at, created_at FROM api_keys WHERE user_id=$1 ORDER BY id DESC', [userId]);
  return rows.map((r) => ({ id: r.id, name: r.name, prefix: r.prefix, scopes: String(r.scopes || '').split(/\s+/).filter(Boolean), revokedAt: r.revoked_at || null, lastUsedAt: r.last_used_at || null, createdAt: r.created_at }));
}

async function revokeKey(userId, id) {
  const r = await q('UPDATE api_keys SET revoked_at=NOW() WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL RETURNING id', [id, userId]);
  if (!r.rowCount) { const e = new Error('Key not found'); e.status = 404; throw e; }
  await audit(userId, 'apikey.revoke', 'api_key', id, null);
  return { ok: true };
}

/** Authenticate a developer API request. Returns { userId, scopes, keyId } or throws 401. */
async function authenticate(req) {
  const auth = String(req.headers.authorization || '');
  const bearer = /^Bearer\s+(.+)$/i.exec(auth);
  const raw = (bearer && bearer[1].trim()) || String(req.headers['x-api-key'] || '').trim();
  const fail = (msg) => { const e = new Error(msg || 'Invalid API key'); e.status = 401; e.expose = true; return e; };
  if (!raw) throw fail('Send an API key: Authorization: Bearer vn_…');
  const m = KEY_RE.exec(raw);
  if (!m) throw fail();
  const row = await one('SELECT * FROM api_keys WHERE prefix=$1', [m[1]]);
  if (!row || row.revoked_at) throw fail();
  const got = Buffer.from(sha256(raw), 'hex');
  const want = Buffer.from(String(row.hash || ''), 'hex');
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) throw fail();
  const feature = await require('./features').effective('developerApi', { userId: row.user_id });
  if (!feature.enabled) { const e = new Error('The developer API is disabled'); e.status = 403; e.expose = true; throw e; }
  const { rateLimit } = require('../../lib/http');
  if (!rateLimit('api-key:' + row.id, RATE_PER_MIN)) { const e = new Error('API rate limit reached. Try again in a minute.'); e.status = 429; e.expose = true; throw e; }
  await q('UPDATE api_keys SET last_used_at=NOW() WHERE id=$1', [row.id]).catch(() => {});
  return { userId: row.user_id, keyId: row.id, scopes: String(row.scopes || '').split(/\s+/).filter(Boolean) };
}

function requireScope(apiKey, scope) {
  const ok = apiKey.scopes.includes('*') || apiKey.scopes.includes(scope);
  if (!ok) { const e = new Error(`This key needs the ${scope} scope`); e.status = 403; e.expose = true; throw e; }
}

/* ------------------------------------------------------------------ developer resources */

async function listApiVenues(userId) {
  const rows = await many('SELECT * FROM venues WHERE owner_user_id=$1 AND archived_at IS NULL ORDER BY id DESC', [userId]);
  const base = platformBase();
  return rows.map((v) => ({ id: v.id, name: v.name, code: v.code, slug: v.permanent_slug || v.slug, url: `${base}/${encodeURIComponent(v.permanent_slug || v.slug)}`, joinUrl: `${base}/join/${v.code}`, createdAt: v.created_at }));
}

async function createApiVenue(userId, body, user) {
  const name = String(body.name || '').trim().slice(0, 60);
  if (name.length < 2) { const e = new Error('Venue name must be at least 2 characters'); e.status = 400; e.expose = true; throw e; }
  await require('./features').requireFeature('publicVenueCreation', { userId });
  const venueData = require('../venues/data');
  const created = await venueData.createVenue(userId, name, body.slug || null);
  await audit(userId, 'api.venue.create', 'venue', created.id, { name });
  dispatchEvent(userId, 'venue.created', { venue: { id: created.id, name: created.name, slug: created.permanentSlug || created.slug } }).catch(() => {});
  return { ...created, createdBy: user && user.id };
}

async function createApiSession(userId, body, user) {
  const name = String(body.name || '').trim().slice(0, 120);
  if (name.length < 2) { const e = new Error('Session name must be at least 2 characters'); e.status = 400; e.expose = true; throw e; }
  const media = body.media === 'video' ? 'video' : 'audio';
  if (media === 'video') await require('./features').requireFeature('videoMeetings', { userId });
  else await require('./features').requireFeature('audioMeetings', { userId });
  let venue = null;
  if (body.venueId != null) {
    venue = await one('SELECT * FROM venues WHERE id=$1 AND owner_user_id=$2', [body.venueId, userId]);
    if (!venue) { const e = new Error('Venue not found'); e.status = 404; e.expose = true; throw e; }
  }
  let code = null;
  for (let i = 0; i < 10 && !code; i++) {
    const c = codes.randCode(6);
    const clash = await one(
      `SELECT 1 FROM scheduled_meetings WHERE lower(code)=lower($1)
       UNION ALL SELECT 1 FROM meeting_history WHERE lower(code)=lower($1)
       UNION ALL SELECT 1 FROM venues WHERE lower(code)=lower($1) LIMIT 1`, [c]
    ).catch(() => null);
    if (!clash) code = c;
  }
  if (!code) { const e = new Error('Could not create a session code'); e.status = 500; throw e; }
  const now = new Date().toISOString();
  const r = await q(
    `INSERT INTO scheduled_meetings (code, name, host_user_id, host_display_name, scheduled_start, status) VALUES ($1,$2,$3,$4,$5,'scheduled') RETURNING *`,
    [code, name, userId, (user && (user.display_name || user.displayName || user.username)) || null, now]
  );
  const row = r.rows[0];
  const base = platformBase();
  const session = { id: row.id, code, name, media, cameraDefault: false, venueId: venue ? venue.id : null, status: 'scheduled', joinUrl: `${base}/join/${code}`, api: `${base}/api/v1/sessions/${code}`, createdAt: now };
  await audit(userId, 'api.session.create', 'session', code, { name, media, venueId: session.venueId });
  dispatchEvent(userId, 'session.created', { session }).catch(() => {});
  return session;
}

async function getApiSession(userId, code) {
  const c = codes.normCode(code);
  const sched = await one('SELECT * FROM scheduled_meetings WHERE lower(code)=lower($1) AND host_user_id=$2', [c, userId]);
  const hist = await one('SELECT * FROM meeting_history WHERE lower(code)=lower($1) AND host_user_id=$2 ORDER BY id DESC LIMIT 1', [c, userId]);
  if (!sched && !hist) { const e = new Error('Session not found'); e.status = 404; e.expose = true; throw e; }
  const base = platformBase();
  return {
    code: c, name: (sched && sched.name) || (hist && hist.name) || 'Session',
    status: hist && !hist.ended_at ? 'live' : (hist ? 'ended' : (sched ? sched.status : 'scheduled')),
    media: 'audio', createdAt: (hist && hist.created_at) || (sched && sched.created_at) || null,
    endedAt: (hist && hist.ended_at) || null, joinUrl: `${base}/join/${c}`,
  };
}

async function getAttendance(userId, code) {
  const c = codes.normCode(code);
  const hist = await one('SELECT * FROM meeting_history WHERE lower(code)=lower($1) AND host_user_id=$2 ORDER BY id DESC LIMIT 1', [c, userId]);
  if (!hist) return { code: c, participants: [] };
  const rows = await many('SELECT participant_id, user_id, display_name, joined_at, left_at FROM meeting_participants_log WHERE meeting_history_id=$1 ORDER BY joined_at ASC', [hist.id]);
  return { code: c, sessionId: hist.id, participants: rows.map((r) => ({ participantId: r.participant_id, userId: r.user_id, name: r.display_name, joinedAt: r.joined_at, leftAt: r.left_at || null })) };
}

/* ------------------------------------------------------------------ webhooks */

function validWebhookUrl(input) {
  let u;
  try { u = new URL(String(input || '').trim()); } catch (_) { return null; }
  if (!['https:', 'http:'].includes(u.protocol)) return null;
  const local = ['localhost', '127.0.0.1', '::1'].includes(u.hostname);
  if (u.protocol === 'http:' && !local) return null;
  return u.toString();
}

async function createWebhook(userId, { url, events } = {}) {
  const clean = validWebhookUrl(url);
  if (!clean) { const e = new Error('Webhook URL must be a valid https URL (http is only allowed for localhost)'); e.status = 400; e.expose = true; throw e; }
  const list = Array.isArray(events) ? events : (typeof events === 'string' && events ? events.split(/[\s,]+/) : []);
  const evs = [...new Set(list.map((s) => String(s).trim()).filter(Boolean))];
  for (const ev of evs) if (!API_EVENTS.includes(ev)) { const e = new Error(`Unknown event ${ev}`); e.status = 400; e.expose = true; throw e; }
  const secret = 'whsec_' + crypto.randomBytes(24).toString('base64url');
  const r = await q('INSERT INTO webhook_endpoints (user_id, url, secret, events) VALUES ($1,$2,$3,$4) RETURNING *', [userId, clean, secret, evs.join(' ')]);
  await audit(userId, 'webhook.create', 'webhook', r.rows[0].id, { url: clean, events: evs });
  return { id: r.rows[0].id, url: clean, events: evs, secret, createdAt: r.rows[0].created_at, notice: 'Signing secret shown once. Store it safely.' };
}

async function listWebhooks(userId) {
  const rows = await many('SELECT id, url, events, active, created_at FROM webhook_endpoints WHERE user_id=$1 ORDER BY id DESC', [userId]);
  return rows.map((r) => ({ id: r.id, url: r.url, events: String(r.events || '').split(/\s+/).filter(Boolean), active: !!Number(r.active), createdAt: r.created_at }));
}

async function removeWebhook(userId, id) {
  const r = await q('DELETE FROM webhook_endpoints WHERE id=$1 AND user_id=$2 RETURNING id', [id, userId]);
  if (!r.rowCount) { const e = new Error('Webhook not found'); e.status = 404; throw e; }
  await audit(userId, 'webhook.remove', 'webhook', id, null);
  return { ok: true };
}

function signPayload(secret, timestamp, body) {
  return 'sha256=' + crypto.createHmac('sha256', String(secret)).update(`${timestamp}.${body}`).digest('hex');
}

/** Queue a signed event for all active endpoints of the user that subscribe to it. */
async function dispatchEvent(userId, event, data) {
  const feature = await require('./features').effective('webhooks', { userId }).catch(() => ({ enabled: true }));
  if (!feature.enabled) return 0;
  let endpoints = [];
  try { endpoints = await many('SELECT * FROM webhook_endpoints WHERE user_id=$1 AND active=1', [userId]); } catch (_) { return 0; }
  const payload = JSON.stringify({ id: crypto.randomUUID(), event, createdAt: new Date().toISOString(), data });
  let n = 0;
  for (const ep of endpoints) {
    const events = String(ep.events || '').split(/\s+/).filter(Boolean);
    if (events.length && !events.includes(event) && !events.includes('*')) continue;
    await q('INSERT INTO webhook_deliveries (endpoint_id, event, payload) VALUES ($1,$2,$3)', [ep.id, event, payload]);
    n++;
  }
  return n;
}

/** Recent webhook delivery attempts for the dashboard. */
async function listDeliveries(userId, limit = 50) {
  const rows = await many(
    `SELECT d.id, d.endpoint_id, d.event, d.status, d.attempts, d.response_status, d.last_error, d.created_at, d.delivered_at, d.next_attempt_at, e.url
     FROM webhook_deliveries d JOIN webhook_endpoints e ON e.id=d.endpoint_id
     WHERE e.user_id=$1 ORDER BY d.id DESC LIMIT $2`,
    [userId, limit]
  ).catch(() => []);
  return rows.map((r) => ({
    id: r.id, endpointId: r.endpoint_id, url: r.url, event: r.event, status: r.status,
    attempts: Number(r.attempts || 0), responseStatus: r.response_status == null ? null : Number(r.response_status),
    lastError: r.last_error || null, createdAt: r.created_at, deliveredAt: r.delivered_at || null, nextAttemptAt: r.next_attempt_at || null,
  }));
}

/** Deliver due webhook rows. `fetchImpl` is injectable for tests. */
async function deliverDue({ limit = 20, fetchImpl = globalThis.fetch } = {}) {
  const due = await many(
    `SELECT d.*, e.url, e.secret, e.active FROM webhook_deliveries d JOIN webhook_endpoints e ON e.id=d.endpoint_id
     WHERE d.status='pending' AND e.active=1 AND (d.next_attempt_at IS NULL OR d.next_attempt_at <= NOW()) ORDER BY d.id ASC LIMIT $1`, [limit]
  ).catch(() => []);
  let delivered = 0;
  for (const row of due) {
    const ts = Math.floor(Date.now() / 1000);
    const body = row.payload;
    const sig = signPayload(row.secret, ts, body);
    let res = null, err = null;
    try {
      res = await fetchImpl(row.url, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'Vaenue-Webhooks/1.0', 'x-vaenue-event': row.event, 'x-vaenue-timestamp': String(ts), 'x-vaenue-signature': sig }, body, signal: AbortSignal.timeout(8000) });
    } catch (e) { err = e.message || 'request failed'; }
    const attempts = Number(row.attempts || 0) + 1;
    if (res && res.ok) {
      await q("UPDATE webhook_deliveries SET status='delivered', attempts=$2, response_status=$3, delivered_at=NOW(), last_error=NULL WHERE id=$1", [row.id, attempts, res.status]);
      delivered++;
    } else {
      const status = attempts >= 5 ? 'failed' : 'pending';
      const waitMs = Math.min(3600000, 30000 * Math.pow(2, attempts - 1));
      const next = new Date(Date.now() + waitMs).toISOString();
      await q('UPDATE webhook_deliveries SET status=$2, attempts=$3, response_status=$4, last_error=$5, next_attempt_at=$6 WHERE id=$1',
        [row.id, status, attempts, res ? res.status : null, err || ('HTTP ' + (res && res.status)), next]);
    }
  }
  return delivered;
}

function startWorker() {
  const timer = setInterval(() => { deliverDue().catch((e) => console.warn('[webhooks]', e.message)); }, 10000);
  if (timer.unref) timer.unref();
  return timer;
}

module.exports = {
  SCOPES, API_EVENTS, RATE_PER_MIN, KEY_RE, sha256, createKey, listKeys, revokeKey, authenticate, requireScope,
  listApiVenues, createApiVenue, createApiSession, getApiSession, getAttendance,
  validWebhookUrl, createWebhook, listWebhooks, removeWebhook, signPayload, dispatchEvent, listDeliveries, deliverDue, startWorker,
};
