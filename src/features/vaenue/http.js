/**
 * Raw HTTP handler for Vaenue host routing:
 * - Commercial host (vaenue.com): serves the pricing/billing entry page; other paths link back to vaenue.org.
 * - Custom domains: validated Host header -> active mapping -> same venue record (or session/app on that domain).
 * - Platform host: permanent venue page at /<slug> (system routes win).
 */
const fs = require('fs');
const path = require('path');
const config = require('../../config');
const domains = require('./domains');
const slugs = require('./slugs');
const { renderVenuePage, renderMessagePage, platformBase } = require('./venue-page');

const PUBLIC_ROOT = config.PUBLIC;
const RESERVED_FIRST = new Set([...slugs.RESERVED]);
const ASSET_PREFIXES = ['/assets/', '/vendor/', '/icons/', '/brand/', '/css/', '/js/', '/img/', '/fonts/', '/features/', '/email/'];

function sendHtml(res, status, html, extra = {}) {
  const buf = Buffer.from(html);
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', ...extra });
  res.end(res.req && res.req.method === 'HEAD' ? undefined : buf);
}

function isAssetPath(p) {
  if (path.extname(p)) return true;
  return ASSET_PREFIXES.some((x) => p.startsWith(x));
}

async function venueHtml(venue, opts = {}) {
  let meetings = [];
  try {
    meetings = await require('../venues/data').venueMeetings(venue.code, 5);
  } catch (_) {}
  return renderVenuePage({
    venue,
    brand: { about: venue.brand_about, accent: venue.brand_accent },
    meetings,
    opts,
  });
}

function serveFile(res, file, status = 200) {
  try {
    const buf = fs.readFileSync(file);
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(buf);
    return true;
  } catch (_) { return false; }
}

module.exports = async function handle(req, res, parsed) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const p = parsed.pathname;
  if (p.startsWith('/api/') || p === '/health' || p === '/ready' || p === '/metrics') return false;
  const host = domains.hostOf(req);
  const kind = domains.hostKind(host);

  if (kind === 'commercial') {
    if (['/', '/pricing', '/plans', '/upgrade', '/billing', '/commercial'].includes(p)) {
      const file = path.join(PUBLIC_ROOT, 'commercial.html');
      if (serveFile(res, file)) return true;
    }
    if (isAssetPath(p)) return false;
    res.writeHead(302, { Location: `${platformBase()}${p === '/' ? '' : p}` });
    res.end();
    return true;
  }

  if (kind === 'custom') {
    if (isAssetPath(p) || p === '/manifest.webmanifest' || p === '/sw.js' || p === '/offline.html') return false;
    let r;
    try { r = await domains.resolveHost(host, p); } catch (e) { console.warn('[domains] resolve', e.message); r = { type: 'unknown' }; }
    if (r.type === 'venue') {
      sendHtml(res, 200, await venueHtml(r.venue, { canonicalUrl: r.canonicalUrl, host, customDomain: true }));
      return true;
    }
    if (r.type === 'session' || r.type === 'app') return false; // shared app shell; same session/venue
    if (r.type === 'suspended') {
      const m = renderMessagePage('Domain paused', 'This branded address is paused. The venue is still available at its permanent Vaenue address: ' + (r.domain.fallbackUrl || platformBase()), 402);
      void m;
      const html = renderMessagePage('Domain paused', 'This branded address is paused. The venue is still available at ' + (r.domain.fallbackUrl || platformBase()), 402).html;
      sendHtml(res, 402, html);
      return true;
    }
    if (r.type === 'pending') {
      sendHtml(res, 404, renderMessagePage('Domain not ready', 'This domain is not verified yet. Use the permanent Vaenue address instead.', 404).html);
      return true;
    }
    sendHtml(res, 404, renderMessagePage('Domain not connected', 'This domain is not connected to a Vaenue venue.', 404).html);
    return true;
  }

  // Platform host: permanent venue slug at /<slug>. System routes and static files win first.
  if (p === '/' || /^\/(login|signup|dashboard|discover|admin|settings|pricing|developers|domains|usage|upgrade|billing)\b/.test(p)) return false;
  const seg = /^\/([A-Za-z0-9-]{2,40})\/?$/.exec(p);
  if (!seg) return false;
  let slug;
  try { slug = decodeURIComponent(seg[1]).toLowerCase(); } catch (_) { slug = seg[1].toLowerCase(); }
  if (RESERVED_FIRST.has(slug) || /^\d+$/.test(slug)) return false;
  let venue = null;
  try { venue = await slugs.getVenueByPermanentSlug(slug); } catch (_) { venue = null; }
  if (!venue) return false;
  sendHtml(res, 200, await venueHtml(venue, { host }));
  return true;
};
