/**
 * Custom domains: customer-owned branded aliases of one venue record.
 * A domain is only an entry point — no copied venue, members or meetings. Venue data stays
 * on the shared platform and the permanent vaenue.org/<slug> address always keeps working.
 */
const crypto = require('crypto');
const dns = require('node:dns').promises;
const config = require('../../config');
const { q, one, many } = require('../../core/db');
const plans = require('../../lib/plans');

const PLATFORM_HOSTS = new Set(['vaenue.org', 'www.vaenue.org', 'localhost', '127.0.0.1', '::1', '0.0.0.0']);
const COMMERCIAL_HOSTS = new Set(['vaenue.com', 'www.vaenue.com']);
const CHALLENGE_PREFIX = '_vaenue-challenge';
const APP_PATHS = new Set(['/login', '/signup', '/dashboard', '/settings', '/discover', '/admin', '/join', '/reset-password', '/verify-email']);

function hostOf(req) {
  const trustProxy = !!config.TRUST_PROXY;
  const raw = (trustProxy && req.headers['x-forwarded-host']) || req.headers.host || '';
  return String(raw).split(',')[0].trim().toLowerCase().replace(/:\d+$/, '');
}

function platformHosts() {
  const set = new Set(PLATFORM_HOSTS);
  try {
    const u = new URL(config.PUBLIC_URL || 'https://vaenue.org');
    set.add(u.hostname.toLowerCase());
    if (!/^www\./.test(u.hostname)) set.add('www.' + u.hostname.toLowerCase());
  } catch (_) {}
  if (config.CANONICAL_HOST) set.add(String(config.CANONICAL_HOST).toLowerCase());
  return set;
}

function commercialHosts() {
  const set = new Set(COMMERCIAL_HOSTS);
  if (config.COMMERCIAL_HOST) {
    const h = String(config.COMMERCIAL_HOST).toLowerCase();
    set.add(h); if (!/^www\./.test(h)) set.add('www.' + h);
  }
  return set;
}

/** Classify a host: platform | commercial | custom. */
function hostKind(host) {
  const h = String(host || '').toLowerCase().replace(/:\d+$/, '');
  if (commercialHosts().has(h)) return 'commercial';
  if (platformHosts().has(h)) return 'platform';
  return 'custom';
}

/** Normalise and validate a customer domain. Accepts a hostname or an https URL. */
function normalizeDomain(input) {
  let raw = String(input || '').trim().toLowerCase();
  const bad = (m) => { const e = new Error(m); e.status = 400; throw e; };
  if (!raw) bad('Enter a domain, e.g. naijastar.com');
  if (/^https?:\/\//.test(raw)) {
    try { raw = new URL(raw).hostname.toLowerCase(); } catch (_) { bad('Enter a valid domain'); }
  }
  raw = raw.replace(/\/.*$/, '').replace(/:\d+$/, '').replace(/\.$/, '');
  if (raw.startsWith('www.')) raw = raw.slice(4);
  if (!/^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(raw)) bad('Enter a valid domain, e.g. naijastar.com');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(raw)) bad('Enter a domain name, not an IP address');
  if (hostKind(raw) !== 'custom') bad('That domain belongs to Vaenue and cannot be connected');
  return raw;
}

/** Normalise a venue path on the custom domain. '/' is allowed; other paths become /name. */
function normalizePath(input, fallback = '/') {
  let p = String(input == null || input === '' ? fallback : input).trim().toLowerCase();
  if (!p.startsWith('/')) p = '/' + p;
  p = p.replace(/\/+$/, '') || '/';
  if (p === '/') return '/';
  if (!/^\/[a-z0-9][a-z0-9-]{0,38}$/.test(p)) { const e = new Error('Path can use lowercase letters, numbers and dashes, e.g. /festival'); e.status = 400; throw e; }
  const seg = p.slice(1);
  if (['join', 'api', 'admin', 'login', 'signup', 'dashboard', 'discover', 'settings'].includes(seg)) {
    const e = new Error('That path is reserved'); e.status = 400; throw e;
  }
  return p;
}

function challengeName(domain) { return `${CHALLENGE_PREFIX}.${domain}`; }
function challengeValue(token) { return `vaenue-verify=${token}`; }

function newToken() { return crypto.randomBytes(16).toString('hex'); }

function publicDomain(row, venue) {
  const base = require('./venue-page').platformBase();
  const perm = venue && (venue.permanent_slug || venue.slug);
  return {
    id: row.id, domain: row.domain, venueId: row.venue_id, venuePath: row.venue_path || '/',
    status: row.status, sslStatus: row.ssl_status || 'none', entitlementStatus: row.entitlement_status || 'active',
    verificationToken: row.verification_token, verifiedAt: row.verified_at || null, lastError: row.last_error || null,
    dns: { type: 'TXT', name: challengeName(row.domain), value: challengeValue(row.verification_token) },
    officialUrl: `https://${row.domain}${row.venue_path && row.venue_path !== '/' ? row.venue_path : '/'}`,
    fallbackUrl: perm ? `${base}/${encodeURIComponent(perm)}` : null,
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

async function entitlementsFor(userId, venueId) {
  const ent = await plans.entitlements(userId);
  const features = require('./features');
  const e = await features.effective('customDomains', { userId, venueId, plan: ent.plan });
  return { plan: ent.plan, allowed: e.enabled, reason: e };
}

async function listDomains(userId) {
  const rows = await many('SELECT * FROM custom_domains WHERE user_id=$1 AND status <> \'removed\' ORDER BY id DESC', [userId]);
  const out = [];
  for (const row of rows) {
    const venue = await one('SELECT * FROM venues WHERE id=$1', [row.venue_id]);
    const ent = await entitlementsFor(userId, row.venue_id).catch(() => ({ allowed: true }));
    const entitled = ent.allowed;
    let r = row;
    if (!entitled && ['active', 'verified', 'provisioning_certificate'].includes(row.status)) {
      await q("UPDATE custom_domains SET status='suspended', entitlement_status='suspended', updated_at=NOW() WHERE id=$1", [row.id]);
      await q('UPDATE domain_mappings SET active=$1 WHERE domain_id=$2', [0, row.id]);
      r = { ...row, status: 'suspended', entitlement_status: 'suspended' };
    } else if (entitled && row.status === 'suspended' && row.entitlement_status === 'suspended') {
      await q("UPDATE custom_domains SET status='active', entitlement_status='active', updated_at=NOW() WHERE id=$1", [row.id]);
      await q('UPDATE domain_mappings SET active=$1 WHERE domain_id=$2', [1, row.id]);
      r = { ...row, status: 'active', entitlement_status: 'active' };
    }
    out.push({ ...publicDomain(r, venue), entitled });
  }
  return out;
}

async function addDomain(userId, { domain, venueId, path }) {
  const host = normalizeDomain(domain);
  if (!venueId) { const e = new Error('Choose a venue for this domain'); e.status = 400; throw e; }
  const venue = await one('SELECT * FROM venues WHERE id=$1 AND owner_user_id=$2', [venueId, userId]);
  if (!venue) { const e = new Error('Venue not found'); e.status = 404; throw e; }
  const ent = await entitlementsFor(userId, venue.id);
  if (!ent.allowed) {
    const err = new Error('Custom domains are not available on your plan. Upgrade to connect a domain.');
    err.status = 403; err.upgrade = true; err.expose = true; throw err;
  }
  const baseSlug = String(venue.slug || venue.permanent_slug || '').replace(/-[0-9]{3,5}$/, '') || 'venue';
  const venuePath = normalizePath(path, '/' + baseSlug);
  const existing = await one('SELECT * FROM custom_domains WHERE lower(domain)=lower($1)', [host]);
  if (existing && existing.status !== 'removed' && Number(existing.user_id) !== Number(userId)) {
    const e = new Error('That domain is already connected to another account'); e.status = 409; e.expose = true; throw e;
  }
  let row;
  if (existing) {
    const r = await q(
      `UPDATE custom_domains SET user_id=$2, venue_id=$3, venue_path=$4, status='awaiting_verification', entitlement_status='active',
        verification_token=$5, verified_at=NULL, ssl_status='none', last_error=NULL, updated_at=NOW()
       WHERE id=$1 RETURNING *`,
      [existing.id, userId, venue.id, venuePath, existing.status === 'removed' ? newToken() : existing.verification_token]
    );
    row = r.rows[0];
  } else {
    const r = await q(
      `INSERT INTO custom_domains (user_id, venue_id, domain, venue_path, status, verification_token) VALUES ($1,$2,$3,$4,'awaiting_verification',$5) RETURNING *`,
      [userId, venue.id, host, venuePath, newToken()]
    );
    row = r.rows[0];
  }
  await require('./features').audit(userId, 'domain.add', 'domain', row.id, { domain: host, venueId: venue.id, path: venuePath });
  return publicDomain(row, venue);
}

/** Check the DNS TXT challenge for a domain. resolveTxt is injectable for tests. */
async function verifyTxt(domain, token, { resolveTxt } = {}) {
  const fn = resolveTxt || ((name) => dns.resolveTxt(name));
  let records = [];
  try { records = await fn(challengeName(domain)); } catch (e) {
    return { ok: false, error: (e && e.code) || 'DNS lookup failed', records: [] };
  }
  const flat = (records || []).map((r) => Array.isArray(r) ? r.join('') : String(r)).map((s) => s.trim());
  const tokenValue = String(token);
  const ok = flat.some((v) => v === tokenValue || v === challengeValue(tokenValue));
  return { ok, error: ok ? null : 'TXT record not found yet', records: flat };
}

async function activateMapping(row, venue) {
  const paths = [...new Set([row.venue_path || '/', '/'])];
  for (const p of paths) {
    const ex = await one('SELECT * FROM domain_mappings WHERE hostname=$1 AND lower(path)=lower($2) AND active=1 LIMIT 1', [row.domain, p]);
    if (ex && (Number(ex.domain_id) !== Number(row.id) || Number(ex.venue_id) !== Number(row.venue_id))) {
      const e = new Error('That domain path is already connected'); e.status = 409; e.expose = true; throw e;
    }
    if (!ex) await q('INSERT INTO domain_mappings (domain_id, hostname, path, venue_id, user_id, active) VALUES ($1,$2,$3,$4,$5,$6)', [row.id, row.domain, p, row.venue_id, row.user_id, 1]);
  }
  void venue;
}

async function verifyDomain(userId, id, { resolveTxt } = {}) {
  const row = await one('SELECT * FROM custom_domains WHERE id=$1 AND user_id=$2 AND status <> \'removed\'', [id, userId]);
  if (!row) { const e = new Error('Domain not found'); e.status = 404; throw e; }
  const venue = await one('SELECT * FROM venues WHERE id=$1', [row.venue_id]);
  if (!venue || Number(venue.owner_user_id) !== Number(userId)) { const e = new Error('Venue not found'); e.status = 404; throw e; }
  const ent = await entitlementsFor(userId, venue.id);
  if (!ent.allowed) { const e = new Error('Custom domains are not available on your plan.'); e.status = 403; e.upgrade = true; e.expose = true; throw e; }
  if (row.status === 'active' && row.verified_at) return publicDomain(row, venue);
  const res = await verifyTxt(row.domain, row.verification_token, { resolveTxt });
  await q('UPDATE custom_domains SET last_checked_at=NOW(), updated_at=NOW() WHERE id=$1', [row.id]);
  if (!res.ok) {
    const r = await q("UPDATE custom_domains SET status='dns_misconfigured', last_error=$2 WHERE id=$1 RETURNING *", [row.id, res.error]);
    await require('./features').audit(userId, 'domain.verify_failed', 'domain', row.id, { domain: row.domain, error: res.error });
    return { ...publicDomain(r.rows[0], venue), verified: false, message: 'Add the TXT record, then verify again.' };
  }
  await activateMapping(row, venue);
  const r = await q(
    `UPDATE custom_domains SET status='active', verified_at=NOW(), ssl_status='pending', entitlement_status='active', last_error=NULL WHERE id=$1 RETURNING *`,
    [row.id]
  );
  await require('./features').audit(userId, 'domain.verify', 'domain', row.id, { domain: row.domain, venueId: row.venue_id });
  return { ...publicDomain(r.rows[0], venue), verified: true, message: 'Domain verified and connected.' };
}

async function removeDomain(userId, id) {
  const row = await one('SELECT * FROM custom_domains WHERE id=$1 AND user_id=$2', [id, userId]);
  if (!row) { const e = new Error('Domain not found'); e.status = 404; throw e; }
  const r = await q("UPDATE custom_domains SET status='removed', updated_at=NOW() WHERE id=$1 RETURNING *", [id]);
  await q('UPDATE domain_mappings SET active=$1 WHERE domain_id=$2', [0, id]);
  await require('./features').audit(userId, 'domain.remove', 'domain', id, { domain: row.domain });
  return { ok: true, domain: r.rows[0].domain };
}

/**
 * Resolve an incoming request host + path.
 * Returns:
 *   { type:'platform' } | { type:'commercial' }
 *   { type:'unknown', host }
 *   { type:'suspended', domain }        (entitlement expired; fallback still works)
 *   { type:'pending', domain }          (not verified yet)
 *   { type:'venue', domain, venue }     (canonical alias for the same venue record)
 *   { type:'session', domain, venue, code }
 *   { type:'app', domain, venue }       (other app paths on an active domain)
 */
async function resolveHost(host, path, { skipEntitlement = false } = {}) {
  const h = String(host || '').toLowerCase().replace(/:\d+$/, '');
  const kind = hostKind(h);
  if (kind !== 'custom') return { type: kind };
  const row = await one('SELECT * FROM custom_domains WHERE lower(domain)=lower($1) LIMIT 1', [h]);
  if (!row || row.status === 'removed') return { type: 'unknown', host: h };
  const venue = await one('SELECT * FROM venues WHERE id=$1', [row.venue_id]);
  if (!venue) return { type: 'unknown', host: h };
  const p = String(path || '/').replace(/\/+$/, '') || '/';
  if (!skipEntitlement) {
    const ent = await entitlementsFor(row.user_id, row.venue_id).catch(() => ({ allowed: true }));
    if (!ent.allowed) {
      if (row.status !== 'suspended') {
        await q("UPDATE custom_domains SET status='suspended', entitlement_status='suspended', updated_at=NOW() WHERE id=$1", [row.id]).catch(() => {});
        await q('UPDATE domain_mappings SET active=$1 WHERE domain_id=$2', [0, row.id]).catch(() => {});
      }
      return { type: 'suspended', domain: publicDomain({ ...row, status: 'suspended', entitlement_status: 'suspended' }, venue), venue };
    }
    if (row.status === 'suspended' && row.entitlement_status === 'suspended') {
      // Renewal restores the custom-domain entitlement.
      await q("UPDATE custom_domains SET status='active', entitlement_status='active', updated_at=NOW() WHERE id=$1", [row.id]).catch(() => {});
      await q('UPDATE domain_mappings SET active=$1 WHERE domain_id=$2', [1, row.id]).catch(() => {});
      row.status = 'active'; row.entitlement_status = 'active';
    }
  }
  if (['pending_setup', 'awaiting_verification', 'dns_misconfigured', 'removed'].includes(row.status)) {
    return { type: 'pending', domain: publicDomain(row, venue), venue };
  }
  if (row.status === 'certificate_error') return { type: 'suspended', domain: publicDomain(row, venue), venue };
  const join = /^\/join\/([A-Za-z0-9-]{3,16})$/.exec(p);
  if (join) return { type: 'session', domain: publicDomain(row, venue), venue, code: join[1].toLowerCase() };
  const canonical = `${require('./venue-page').platformBase()}/${encodeURIComponent(venue.permanent_slug || venue.slug)}`;
  const venuePaths = new Set(['/', String(row.venue_path || '/').toLowerCase(), '/' + String(venue.permanent_slug || venue.slug).toLowerCase()]);
  if (venuePaths.has(p.toLowerCase())) return { type: 'venue', domain: publicDomain(row, venue), venue, canonicalUrl: canonical };
  if (APP_PATHS.has(p) || APP_PATHS.has('/' + p.split('/')[1])) return { type: 'app', domain: publicDomain(row, venue), venue };
  return { type: 'unknown', host: h, domain: publicDomain(row, venue) };
}

/** Recent domain audit lines for the dashboard. */
async function recentAudit(userId, limit = 20) {
  const rows = await many(
    `SELECT a.id, a.action, a.target_id, a.detail, a.created_at FROM audit_logs a
     JOIN custom_domains d ON CAST(d.id AS TEXT) = a.target_id
     WHERE a.target_type='domain' AND d.user_id=$1 ORDER BY a.id DESC LIMIT $2`,
    [userId, limit]
  ).catch(() => []);
  return rows.map((r) => ({ id: r.id, action: r.action, domainId: r.target_id, detail: r.detail || null, at: r.created_at }));
}

/**
 * Periodic DNS/entitlement recheck. Re-verifies TXT records for connected domains,
 * activates domains whose DNS now passes, and marks active domains whose DNS was removed.
 * resolveTxt is injectable for tests.
 */
async function recheckDomains({ resolveTxt } = {}) {
  const rows = await many("SELECT * FROM custom_domains WHERE status IN ('awaiting_verification','dns_misconfigured','active','verified','suspended')").catch(() => []);
  let changed = 0;
  for (const row of rows) {
    const venue = await one('SELECT * FROM venues WHERE id=$1', [row.venue_id]).catch(() => null);
    if (!venue) continue;
    const ent = await entitlementsFor(row.user_id, row.venue_id).catch(() => ({ allowed: true }));
    if (!ent.allowed) {
      if (row.status !== 'suspended') {
        await q("UPDATE custom_domains SET status='suspended', entitlement_status='suspended', updated_at=NOW() WHERE id=$1", [row.id]).catch(() => {});
        await q('UPDATE domain_mappings SET active=$1 WHERE domain_id=$2', [0, row.id]).catch(() => {});
        changed++;
      }
      continue;
    }
    if (row.status === 'suspended' && row.entitlement_status === 'suspended') {
      await q("UPDATE custom_domains SET status='active', entitlement_status='active', updated_at=NOW() WHERE id=$1", [row.id]).catch(() => {});
      await q('UPDATE domain_mappings SET active=$1 WHERE domain_id=$2', [1, row.id]).catch(() => {});
      changed++;
      continue;
    }
    if (row.status === 'suspended') continue;
    const res = await verifyTxt(row.domain, row.verification_token, { resolveTxt });
    await q('UPDATE custom_domains SET last_checked_at=NOW(), updated_at=NOW() WHERE id=$1', [row.id]).catch(() => {});
    if (res.ok) {
      if (['awaiting_verification', 'dns_misconfigured', 'verified'].includes(row.status)) {
        try { await activateMapping(row, venue); } catch (_) {}
        await q("UPDATE custom_domains SET status='active', verified_at=COALESCE(verified_at,NOW()), ssl_status=CASE WHEN ssl_status IS NULL OR ssl_status='none' THEN 'pending' ELSE ssl_status END, entitlement_status='active', last_error=NULL WHERE id=$1", [row.id]).catch(() => {});
        await require('./features').audit(row.user_id, 'domain.recheck_active', 'domain', row.id, { domain: row.domain }).catch(() => {});
        changed++;
      }
    } else if (row.status === 'active' || row.status === 'verified') {
      await q("UPDATE custom_domains SET status='dns_misconfigured', last_error=$2 WHERE id=$1", [row.id, res.error]).catch(() => {});
      await q('UPDATE domain_mappings SET active=$1 WHERE domain_id=$2', [0, row.id]).catch(() => {});
      await require('./features').audit(row.user_id, 'domain.recheck_failed', 'domain', row.id, { domain: row.domain, error: res.error }).catch(() => {});
      changed++;
    } else {
      await q("UPDATE custom_domains SET status='dns_misconfigured', last_error=$2 WHERE id=$1", [row.id, res.error]).catch(() => {});
    }
  }
  return changed;
}

/** Worker: recheck connected domains every 10 minutes. Returns the interval (unref'd). */
function startWorker() {
  const timer = setInterval(() => { recheckDomains().catch((e) => console.warn('[domains] recheck', e.message)); }, 10 * 60 * 1000);
  if (timer.unref) timer.unref();
  return timer;
}

module.exports = {
  PLATFORM_HOSTS, COMMERCIAL_HOSTS, challengeName, challengeValue,
  hostOf, hostKind, platformHosts, commercialHosts, normalizeDomain, normalizePath,
  publicDomain, entitlementsFor, listDomains, addDomain, verifyTxt, verifyDomain, removeDomain, resolveHost,
  recentAudit, recheckDomains, startWorker,
};
