/**
 * Dynamic top bar configuration: a breadcrumb trail plus one "differentiator" per page.
 * The client (public/js/topbar.js) reads GET /api/topbar and paints the bar for the
 * current path. Admins switch the differentiator or add page entries at /admin/topbar.
 * Saved in app_settings under 'vaenue.topbar'; defaults below apply when nothing is saved.
 */
const KEY = 'vaenue.topbar';

const DIFFERENTIATORS = [
  { id: 'auto', label: 'Automatic (home: greeting; other pages: quick links)' },
  { id: 'auth', label: 'Greeting: "Hi, Log in or Sign up" (or "Hi, Name")' },
  { id: 'links', label: 'Quick links / action items' },
  { id: 'search', label: 'Search box' },
  { id: 'join', label: 'Join code box' },
  { id: 'none', label: 'Nothing (breadcrumb only)' },
];
const MODES = new Set(DIFFERENTIATORS.map((d) => d.id));

const HOME = { label: 'Home', href: '/' };
const link = (label, href) => ({ label, href });

const DEFAULT_PAGES = [
  { key: 'home', label: 'Home', match: '^/$', mode: 'auth', lead: '', trail: [],
    links: [link('Create event', '/create'), link('Dashboard', '/dashboard')] },
  { key: 'search', label: 'Search', match: '^/search', mode: 'search', lead: '', trail: [HOME, link('Discover', '/discover')], links: [] },
  { key: 'discover', label: 'Discover', match: '^/discover', mode: 'links', lead: '', trail: [HOME],
    links: [link('Live now', '/discover?status=live'), link('Upcoming', '/discover?status=upcoming'), link('Books', '/books'), link('Create event', '/create')] },
  { key: 'event', label: 'Event', match: '^/e/', mode: 'links', lead: '', trail: [HOME, link('Discover', '/discover')],
    links: [link('Discover', '/discover'), link('Create event', '/create')] },
  { key: 'create', label: 'Create event', match: '^/create', mode: 'links', lead: '', trail: [HOME],
    links: [link('Discover', '/discover'), link('Dashboard', '/dashboard')] },
  { key: 'feed', label: 'Feed', match: '^/feed', mode: 'links', lead: '', trail: [HOME],
    links: [link('New post', '/feed?compose=1'), link('Messages', '/messages'), link('Create event', '/create')] },
  { key: 'messages', label: 'Messages', match: '^/messages', mode: 'links', lead: '', trail: [HOME],
    links: [link('Feed', '/feed'), link('Find people', '/search?tab=people')] },
  { key: 'dashboard', label: 'Dashboard', match: '^/dashboard', mode: 'links', lead: '', trail: [HOME],
    links: [link('Create event', '/create'), link('Host tools', '/host'), link('Past sessions', '/sessions')] },
  { key: 'projects', label: 'Projects', match: '^/(projects|p/)', mode: 'links', lead: '', trail: [HOME, link('Dashboard', '/dashboard')],
    links: [link('Dashboard', '/dashboard'), link('Past sessions', '/sessions')] },
  { key: 'books', label: 'Books', match: '^/(books|bible)', mode: 'links', lead: '', trail: [HOME],
    links: [link('Bible', '/books?corpus=bible'), link('Qur’an', '/books?corpus=quran')] },
  { key: 'market', label: 'Marketplace', match: '^/market', mode: 'links', lead: '', trail: [HOME],
    links: [link('Discover', '/discover'), link('Materials', '/materials')] },
  { key: 'materials', label: 'Materials', match: '^/materials', mode: 'links', lead: '', trail: [HOME],
    links: [link('Marketplace', '/market'), link('Create event', '/create')] },
  { key: 'wallet', label: 'Credit wallet', match: '^/wallet', mode: 'links', lead: '', trail: [HOME, link('Dashboard', '/dashboard')],
    links: [link('Plans', '/upgrade'), link('Billing', '/billing')] },
  { key: 'plans', label: 'Plans & pricing', match: '^/(upgrade|pricing)', mode: 'links', lead: '', trail: [HOME],
    links: [link('Billing', '/billing'), link('Wallet', '/wallet')] },
  { key: 'billing', label: 'Plan & billing', match: '^/billing', mode: 'links', lead: '', trail: [HOME, link('Dashboard', '/dashboard')],
    links: [link('Plans', '/upgrade'), link('Wallet', '/wallet')] },
  { key: 'host', label: 'Host tools', match: '^/host', mode: 'links', lead: '', trail: [HOME, link('Dashboard', '/dashboard')],
    links: [link('Dashboard', '/dashboard'), link('Create event', '/create')] },
  { key: 'sessions', label: 'Sessions', match: '^/sessions', mode: 'links', lead: '', trail: [HOME, link('Dashboard', '/dashboard')],
    links: [link('Dashboard', '/dashboard'), link('Whiteboard', '/whiteboard')] },
  { key: 'session', label: 'Session', match: '^/session/', mode: 'links', lead: '', trail: [HOME, link('Sessions', '/sessions')],
    links: [link('Sessions', '/sessions'), link('Dashboard', '/dashboard')] },
  { key: 'whiteboard', label: 'Whiteboard', match: '^/whiteboard', mode: 'links', lead: '', trail: [HOME, link('Dashboard', '/dashboard')],
    links: [link('Dashboard', '/dashboard'), link('Sessions', '/sessions')] },
  { key: 'usage', label: 'Usage', match: '^/usage', mode: 'links', lead: '', trail: [HOME, link('Dashboard', '/dashboard')],
    links: [link('Plans', '/upgrade')] },
  { key: 'domains', label: 'Custom domains', match: '^/domains', mode: 'links', lead: '', trail: [HOME, link('Dashboard', '/dashboard')],
    links: [link('Usage', '/usage'), link('Developer docs', '/developers')] },
  { key: 'profile', label: 'Profile', match: '^/(u/|me)', mode: 'links', lead: '', trail: [HOME, link('Feed', '/feed')],
    links: [link('Feed', '/feed'), link('Dashboard', '/dashboard')] },
  { key: 'settings', label: 'Settings', match: '^/settings', mode: 'links', lead: '', trail: [HOME],
    links: [link('Profile', '/me'), link('Billing', '/billing')] },
  { key: 'supports', label: 'Supports', match: '^/supports', mode: 'links', lead: '', trail: [HOME], links: [link('Admin', '/admin')] },
  { key: 'venues', label: 'Venues', match: '^/venues', mode: 'links', lead: '', trail: [HOME],
    links: [link('Discover', '/discover'), link('Create event', '/create')] },
  { key: 'admin_topbar', label: 'Top bar', match: '^/admin/topbar', mode: 'links', lead: '', trail: [HOME, link('Admin', '/admin')],
    links: [link('Admin', '/admin'), link('Feature switches', '/admin/features')] },
  { key: 'admin_features', label: 'Feature switches', match: '^/admin/features', mode: 'links', lead: '', trail: [HOME, link('Admin', '/admin')],
    links: [link('Admin', '/admin'), link('Top bar', '/admin/topbar')] },
  { key: 'admin', label: 'Admin', match: '^/admin', mode: 'links', lead: '', trail: [HOME],
    links: [link('Feature switches', '/admin/features'), link('Top bar', '/admin/topbar')] },
  { key: 'account', label: 'Account', match: '^/(login|signup|forgot-password|reset-password|verify-email)', mode: 'none', lead: '', trail: [HOME], links: [] },
  // Permanent venue pages live at /<slug>; keep this last so named routes win.
  { key: 'venue', label: 'Venue', match: '^/[A-Za-z0-9][A-Za-z0-9-]{1,39}/?$', mode: 'links', lead: '', trail: [HOME],
    links: [link('Discover', '/discover'), link('Create event', '/create')] },
];

function safeHref(href) {
  const s = String(href == null ? '' : href).trim();
  if (/^\/(?!\/)[^\s]*$/.test(s) || /^https:\/\/[^\s]+$/.test(s)) return s.slice(0, 300);
  return '';
}

function cleanLinks(list, max) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, max).map((l) => ({
    label: String((l && l.label) || '').trim().slice(0, 60),
    href: safeHref(l && l.href),
  })).filter((l) => l.label && l.href);
}

/** Validate and normalise one page entry. Returns null when it is unusable. */
function normalizePage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const key = String(raw.key || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
  const label = String(raw.label || '').trim().slice(0, 60);
  const match = String(raw.match || '').trim().slice(0, 200);
  if (!key || !label || !match) return null;
  try { new RegExp(match); } catch (_) { return null; }
  const mode = MODES.has(raw.mode) ? raw.mode : 'auto';
  return {
    key,
    label,
    match,
    mode,
    lead: String(raw.lead || '').trim().slice(0, 120),
    trail: cleanLinks(raw.trail, 6),
    links: cleanLinks(raw.links, 8),
  };
}

function normalizePages(pages) {
  if (!Array.isArray(pages)) return null;
  const out = [];
  const seen = new Set();
  for (const raw of pages.slice(0, 80)) {
    const p = normalizePage(raw);
    if (!p || seen.has(p.key)) continue;
    seen.add(p.key);
    out.push(p);
  }
  return out.length ? out : null;
}

function defaults() {
  return JSON.parse(JSON.stringify(DEFAULT_PAGES));
}

let cache = null;

/** Effective config: saved pages (if any) merged over defaults, plus the differentiator list. */
async function getConfig({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cache.at < 15000) return cache.value;
  let pages = null;
  try {
    const { one } = require('../../core/db');
    const row = await one('SELECT value FROM app_settings WHERE key=$1', [KEY]);
    if (row) pages = normalizePages(JSON.parse(row.value).pages);
  } catch (_) { pages = null; }
  const value = { pages: pages || defaults(), differentiators: DIFFERENTIATORS };
  cache = { at: Date.now(), value };
  return value;
}

async function saveConfig(input, actorId) {
  const pages = normalizePages(input && input.pages);
  if (!pages) { const e = new Error('Add at least one valid page entry (key, label and a valid match pattern).'); e.status = 400; throw e; }
  const { q } = require('../../core/db');
  await q(
    `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ($1,$2,$3,NOW())
     ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=NOW()`,
    [KEY, JSON.stringify({ pages }), actorId || null]
  );
  cache = null;
  try { await require('./features').audit(actorId, 'topbar.save', 'topbar', KEY, { pages: pages.length }); } catch (_) {}
  return getConfig({ fresh: true });
}

async function resetConfig(actorId) {
  const { q } = require('../../core/db');
  await q('DELETE FROM app_settings WHERE key=$1', [KEY]);
  cache = null;
  try { await require('./features').audit(actorId, 'topbar.reset', 'topbar', KEY, null); } catch (_) {}
  return getConfig({ fresh: true });
}

module.exports = { KEY, DIFFERENTIATORS, DEFAULT_PAGES, normalizePage, normalizePages, getConfig, saveConfig, resetConfig };
