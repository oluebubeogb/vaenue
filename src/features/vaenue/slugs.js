/**
 * Permanent venue slugs (vaenue.org/<slug>) and route compatibility.
 * - Unique in the database (unique index on lower(permanent_slug)).
 * - Allocated with a short numeric suffix when the requested slug is taken (festival-2563).
 * - Never changes when the venue display name changes.
 * - Reserved system routes cannot be allocated.
 * - Deleted slugs are kept as tombstones so they are not reused immediately.
 */
const crypto = require('crypto');
const { q, one, tx } = require('../../core/db');
const codes = require('../../lib/codes');

const EXTRA_RESERVED = [
  'join', 'j', 'admin', 'administrator', 'dashboard', 'discover', 'search', 'settings', 'account', 'login', 'logout',
  'signup', 'signin', 'register', 'forgot-password', 'reset-password', 'verify-email', 'api', 'assets', 'static',
  'health', 'ready', 'metrics', 'pricing', 'price', 'plans', 'plan', 'commercial', 'developers', 'developer', 'docs',
  'documentation', 'embed', 'terms', 'privacy', 'legal', 'about', 'contact', 'support', 'help', 'status', 'blog',
  'custom-domains', 'domains', 'domain', 'usage', 'billing', 'upgrade', 'wallet', 'payments', 'checkout', 'invoices',
  'admin-features', 'features', 'new', 'create', 'venues', 'venue', 'events', 'event', 'room', 'rooms', 'live',
  'www', 'app', 'mail', 'rtc', 'turn', 'files', 'cdn', 'com', 'org', 'vaenue', 'support-vaenue', 'me', 'u', 'v',
  'whitelist', 'webhooks', 'keys', 'developer', 'developers', 'manifest.webmanifest', 'favicon.ico', 'robots.txt',
  'sw.js', 'offline', 'welcome', 'commercial.html',
];
const RESERVED = new Set([...codes.RESERVED, ...EXTRA_RESERVED]);
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const MAX_LEN = 40;
const SUFFIX_MIN = 1000;
const SUFFIX_MAX = 99999;

function isReserved(slug) {
  const s = String(slug || '').toLowerCase();
  return RESERVED.has(s) || (/^\d+$/.test(s));
}

/** Normalise a requested venue name/slug. Returns a clean base slug (no suffix). */
function normalizeSlug(input) {
  let s = String(input || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  s = s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-');
  if (s.length > MAX_LEN) s = s.slice(0, MAX_LEN).replace(/-+$/g, '');
  return s;
}

/** Validate a requested slug; throws 400 for empty, invalid, reserved or too short values. */
function validateBase(input) {
  const base = normalizeSlug(input);
  if (!base) { const e = new Error('Enter a venue name with letters or numbers'); e.status = 400; throw e; }
  if (base.length < 2) { const e = new Error('Venue links need at least 2 characters'); e.status = 400; throw e; }
  if (!SLUG_RE.test(base)) { const e = new Error('Venue links can use lowercase letters, numbers and dashes'); e.status = 400; throw e; }
  if (isReserved(base)) { const e = new Error('That link is reserved - try another'); e.status = 400; throw e; }
  return base;
}

function randomSuffix(rng) {
  const r = typeof rng === 'function' ? rng : Math.random;
  return String(SUFFIX_MIN + Math.floor(r() * (SUFFIX_MAX - SUFFIX_MIN + 1)));
}

async function isTaken(client, slug, exceptVenueId) {
  const runner = client || { query: q };
  const r = await runner.query(
    `SELECT 1 FROM venues WHERE (lower(permanent_slug)=$1 OR lower(slug)=$1) AND id IS DISTINCT FROM $2 LIMIT 1`,
    [slug, exceptVenueId || null]
  );
  const rows = r.rows || [];
  if (rows.length) return true;
  const t = await runner.query('SELECT 1 FROM venue_slug_tombstones WHERE lower(slug)=lower($1) LIMIT 1', [slug]);
  return (t.rows || []).length > 0;
}

/**
 * Allocate and persist a permanent slug for an existing venue.
 * Tries the base first, then a short numeric suffix until the unique constraint accepts it.
 */
async function assignPermanentSlug(venueId, requested, { rng, maxTries = 12 } = {}) {
  let base;
  try { base = validateBase(requested); } catch (_) { base = ''; }
  if (!base) base = 'venue';
  for (let i = 0; i < maxTries; i++) {
    const candidate = i === 0 ? base : `${base.slice(0, MAX_LEN - 6)}-${randomSuffix(rng)}`;
    if (i === 0 && isReserved(candidate)) continue;
    try {
      const row = await tx(async (client) => {
        if (await isTaken(client, candidate, venueId)) return null;
        const r = await client.query(
          'UPDATE venues SET permanent_slug=$2 WHERE id=$1 AND (permanent_slug IS NULL OR permanent_slug=\'\') RETURNING *',
          [venueId, candidate]
        );
        return (r.rows || [])[0] || null;
      });
      if (row) return row;
      if (i === 0) continue; // base was taken: try with a suffix
    } catch (e) {
      if (e && (e.code === '23505' || /UNIQUE constraint/i.test(e.message || ''))) continue; // collision, retry
      throw e;
    }
  }
  const e = new Error('Could not allocate a permanent venue link');
  e.status = 500;
  throw e;
}

async function getVenueByPermanentSlug(slug) {
  const s = String(slug || '').toLowerCase();
  if (!s || !SLUG_RE.test(s) || isReserved(s)) return null;
  const row = await one('SELECT * FROM venues WHERE lower(permanent_slug)=lower($1) LIMIT 1', [s]);
  return row || null;
}

/** Record a tombstone for a released slug. */
async function tombstone(slug, venueId) {
  if (!slug) return;
  await q(
    `INSERT INTO venue_slug_tombstones (slug, venue_id) VALUES ($1,$2)
     ON CONFLICT (slug) DO UPDATE SET venue_id=EXCLUDED.venue_id, released_at=NOW()`,
    [String(slug).toLowerCase(), venueId || null]
  ).catch(() => {});
}

/** Allocate permanent slugs for venues that do not have one yet. Safe to run on every boot. */
async function backfillPermanentSlugs() {
  let rows = [];
  try {
    rows = (await q("SELECT id, slug, name FROM venues WHERE permanent_slug IS NULL OR permanent_slug=''")).rows || [];
  } catch (_) { return 0; }
  let n = 0;
  for (const row of rows) {
    const base = normalizeSlug(row.slug || row.name) || 'venue';
    try {
      const updated = await assignPermanentSlug(row.id, base);
      if (updated) n++;
    } catch (e) { console.warn('[slugs] backfill', row.id, e.message); }
  }
  return n;
}

module.exports = {
  RESERVED, EXTRA_RESERVED, SLUG_RE, MAX_LEN, SUFFIX_MIN, SUFFIX_MAX,
  isReserved, normalizeSlug, validateBase, randomSuffix, assignPermanentSlug, getVenueByPermanentSlug,
  tombstone, backfillPermanentSlugs,
};
