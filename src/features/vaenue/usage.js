/**
 * Usage metering and resource allowances.
 * - Raw measured usage events go to usage_records with a unique idempotency key.
 * - Billed/credited usage goes to usage_ledger (separate from measured usage).
 * - Duplicate events never double count (ON CONFLICT DO NOTHING on the idempotency key).
 * - Server-side sampler records audio participant-minutes for active room participants each
 *   minute; video/screen minutes are recorded from room participants' device state, with
 *   server-side checks on the participant credential and room membership.
 */
const { q, one, many, tx } = require('../../core/db');

const KINDS = {
  audio_participant_minutes: { unit: 'minute', label: 'Audio participant-minutes' },
  video_participant_minutes: { unit: 'minute', label: 'Video participant-minutes' },
  screen_share_minutes: { unit: 'minute', label: 'Screen-share minutes' },
  recording_minutes: { unit: 'minute', label: 'Recording minutes' },
  storage_mb: { unit: 'MB', label: 'Stored files' },
  transcription_minutes: { unit: 'minute', label: 'Transcription minutes' },
  ai_summary: { unit: 'call', label: 'AI summaries' },
  ai_usage: { unit: 'call', label: 'AI requests' },
};

// Included monthly allowances per plan. Editable from the admin API (/api/admin/usage/allowances).
const DEFAULT_ALLOWANCES = {
  free: { audio_participant_minutes: 2000, video_participant_minutes: 60, screen_share_minutes: 60, recording_minutes: 15, storage_mb: 250, transcription_minutes: 30, ai_summary: 5, ai_usage: 20 },
  pro: { audio_participant_minutes: 12000, video_participant_minutes: 600, screen_share_minutes: 300, recording_minutes: 180, storage_mb: 2048, transcription_minutes: 300, ai_summary: 100, ai_usage: 500 },
  business: { audio_participant_minutes: 30000, video_participant_minutes: 1800, screen_share_minutes: 900, recording_minutes: 600, storage_mb: 5120, transcription_minutes: 900, ai_summary: 300, ai_usage: 1500 },
  organisation: { audio_participant_minutes: 80000, video_participant_minutes: 5000, screen_share_minutes: 2400, recording_minutes: 1800, storage_mb: 10240, transcription_minutes: 2400, ai_summary: 1000, ai_usage: 5000 },
};

const ALLOW_KEY = 'vaenue.usage_allowances';
let allowanceCache = null;

async function getAllowances({ fresh = false } = {}) {
  if (!fresh && allowanceCache && Date.now() - allowanceCache.at < 30000) return allowanceCache.value;
  let value = JSON.parse(JSON.stringify(DEFAULT_ALLOWANCES));
  try {
    const r = await one('SELECT value FROM app_settings WHERE key=$1', [ALLOW_KEY]);
    if (r) {
      const saved = JSON.parse(r.value);
      for (const plan of Object.keys(DEFAULT_ALLOWANCES)) value[plan] = { ...value[plan], ...(saved[plan] || {}) };
    }
  } catch (_) {}
  allowanceCache = { at: Date.now(), value };
  return value;
}

async function setAllowances(patch, actorId) {
  const current = await getAllowances({ fresh: true });
  const next = JSON.parse(JSON.stringify(current));
  for (const [plan, vals] of Object.entries(patch || {})) {
    if (!next[plan]) continue;
    for (const [k, v] of Object.entries(vals || {})) {
      const n = Number(v);
      if (KINDS[k] && Number.isFinite(n) && n >= 0) next[plan][k] = n;
    }
  }
  await q(
    `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ($1,$2,$3,NOW())
     ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=NOW()`,
    [ALLOW_KEY, JSON.stringify(next), actorId || null]
  );
  allowanceCache = null;
  try { await require('./features').audit(actorId, 'usage.allowances', 'usage', ALLOW_KEY, next); } catch (_) {}
  return next;
}

/**
 * Record one usage event. Idempotent by idempotencyKey.
 * Returns { duplicate: false, record, ledger } for a new event, or { duplicate: true, record }.
 */
async function recordUsage({ idempotencyKey, userId = null, venueId = null, sessionCode = null, kind, quantity = 1, unit, billable = true, source = 'server', metadata = null, occurredAt = null }) {
  if (!idempotencyKey) throw Object.assign(new Error('idempotencyKey is required'), { status: 400 });
  if (!KINDS[kind]) throw Object.assign(new Error('Unknown usage kind'), { status: 400 });
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty < 0) throw Object.assign(new Error('quantity must be a non-negative number'), { status: 400 });
  const meta = metadata == null ? null : (typeof metadata === 'string' ? metadata : JSON.stringify(metadata));
  return tx(async (client) => {
    const ins = await client.query(
      `INSERT INTO usage_records (idempotency_key, user_id, venue_id, session_code, kind, quantity, unit, billable, source, metadata, occurred_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,${occurredAt ? '$11' : 'NOW()'})
       ON CONFLICT (idempotency_key) DO NOTHING RETURNING *`,
      occurredAt
        ? [idempotencyKey, userId, venueId, sessionCode, kind, qty, unit || KINDS[kind].unit, billable ? 1 : 0, source, meta, occurredAt]
        : [idempotencyKey, userId, venueId, sessionCode, kind, qty, unit || KINDS[kind].unit, billable ? 1 : 0, source, meta]
    );
    const record = (ins.rows || [])[0];
    if (!record) {
      const ex = await client.query('SELECT * FROM usage_records WHERE idempotency_key=$1', [idempotencyKey]);
      return { duplicate: true, record: (ex.rows || [])[0] || null };
    }
    const delta = billable ? qty : 0;
    const led = await client.query(
      'INSERT INTO usage_ledger (record_id, user_id, kind, delta, reason) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [record.id, userId, kind, delta, 'measured']
    );
    return { duplicate: false, record, ledger: (led.rows || [])[0] || null };
  });
}

/** Add a correction or refund line to the ledger (measured usage stays untouched). */
async function adjustUsage({ recordId, userId, kind, delta, reason = 'correction' }) {
  const r = await q('INSERT INTO usage_ledger (record_id, user_id, kind, delta, reason) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    [recordId || null, userId || null, kind, Number(delta), reason]);
  return (r.rows || [])[0] || null;
}

function monthStart(now = Date.now()) {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
}

async function usedByKind(userId, since) {
  const rows = await many(
    `SELECT kind, COALESCE(SUM(quantity), 0) AS used FROM usage_records
     WHERE user_id=$1 AND billable=1 AND occurred_at >= $2 GROUP BY kind`,
    [userId, since]
  ).catch(() => []);
  const out = {};
  for (const r of rows) out[r.kind] = Number(r.used) || 0;
  return out;
}

/** Usage visibility for one user: used this month, included allowance, remaining. */
async function summary(userId) {
  const plan = userId ? (await require('../../lib/plans').entitlements(userId)).plan : 'free';
  const allowances = (await getAllowances())[plan] || DEFAULT_ALLOWANCES.free;
  const since = monthStart();
  const used = userId ? await usedByKind(userId, since) : {};
  const lines = Object.keys(KINDS).map((kind) => {
    const included = allowances[kind] == null ? null : Number(allowances[kind]);
    const u = Number(used[kind] || 0);
    return { kind, label: KINDS[kind].label, unit: KINDS[kind].unit, used: u, included, remaining: included == null ? null : Math.max(0, included - u), over: included != null && u >= included };
  });
  const restricted = lines.some((l) => l.over);
  return { plan, monthStart: since, lines, restricted };
}

/** True if adding `quantity` keeps this kind within the plan's monthly allowance. */
async function hasAllowance(userId, kind, quantity = 1) {
  if (!userId) return true;
  const s = await summary(userId);
  const line = s.lines.find((l) => l.kind === kind);
  if (!line || line.included == null) return true;
  return line.used + Number(quantity) <= line.included;
}

/** Throw a 403 upgrade error when this use would go over the caller's monthly allowance. */
async function requireAllowance(userId, kind, quantity = 1, message) {
  if (!(await hasAllowance(userId, kind, quantity))) {
    const k = KINDS[kind];
    const e = new Error(message || `Your ${(k ? k.label : kind).toLowerCase()} allowance for this month is used up. Upgrade for more.`);
    e.status = 403; e.upgrade = true; e.expose = true; e.code = 'usage_allowance';
    throw e;
  }
}

/** Sample live rooms: one audio participant-minute per ACTIVE participant per minute bucket. */
async function sampleActiveMeetings(meetingsMap, now = Date.now()) {
  if (!meetingsMap || !meetingsMap.size) return 0;
  const bucket = Math.floor(now / 60000);
  const touched = new Set();
  let recorded = 0;
  for (const meeting of meetingsMap.values()) {
    if (!meeting || !meeting.participants) continue;
    const hostUserId = meeting.hostUserId || null;
    const code = meeting.code;
    for (const p of meeting.participants.values()) {
      if (!p || p.status !== 'ACTIVE') continue;
      const userId = p.userId || hostUserId;
      if (!userId) continue;
      const key = `audio:${code}:${p.id}:${bucket}`;
      touched.add(key);
      if (await recordUsage({ idempotencyKey: key, userId, sessionCode: code, kind: 'audio_participant_minutes', quantity: 1, source: 'sampler' }).catch(() => null)) recorded++;
      // Room participants report camera/screen state; bill the same minute bucket once.
      if (p.usageVideo || p.mediaState?.video) {
        const vkey = `video:${code}:${p.id}:${bucket}`;
        touched.add(vkey);
        await recordUsage({ idempotencyKey: vkey, userId, sessionCode: code, kind: 'video_participant_minutes', quantity: 1, source: 'participant-report' }).catch(() => null);
      }
      if (p.usageScreen || p.mediaState?.screen) {
        const skey = `screen:${code}:${p.id}:${bucket}`;
        touched.add(skey);
        await recordUsage({ idempotencyKey: skey, userId, sessionCode: code, kind: 'screen_share_minutes', quantity: 1, source: 'participant-report' }).catch(() => null);
      }
    }
  }
  return recorded;
}

/** Worker: sample active meetings every 60 s. Returns the interval (unref'd). */
function startWorker(meetingsMap) {
  const timer = setInterval(() => {
    try { sampleActiveMeetings(meetingsMap).catch((e) => console.warn('[usage]', e.message)); } catch (_) {}
  }, 60000);
  if (timer.unref) timer.unref();
  return timer;
}

module.exports = { KINDS, DEFAULT_ALLOWANCES, getAllowances, setAllowances, recordUsage, adjustUsage, summary, hasAllowance, requireAllowance, monthStart, sampleActiveMeetings, startWorker };
