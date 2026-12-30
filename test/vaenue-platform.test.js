'use strict';
// Vaenue platform transformation tests (no database needed): runtime feature resolution,
// permanent slug rules, custom-domain validation, developer keys/webhooks and audio-first UI.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

const catalog = require('../src/features/vaenue/catalog');
const features = require('../src/features/vaenue/features');
const slugs = require('../src/features/vaenue/slugs');
const domains = require('../src/features/vaenue/domains');
const developer = require('../src/features/vaenue/developer');
const usage = require('../src/features/vaenue/usage');

/* ---------------------------------------------------------------- feature switches */

test('feature catalogue keys are unique and cover the blueprint switches', () => {
  const keys = catalog.CATALOG.map((f) => f.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const k of ['audioMeetings', 'videoMeetings', 'screenShare', 'recording', 'customDomains', 'developerApi', 'webhooks', 'discovery', 'publicVenueCreation', 'aiSummaries']) {
    assert.ok(keys.includes(k), `missing ${k}`);
  }
});

function fakeData(rows = [], featureRows = []) {
  const overrides = new Map();
  for (const r of rows) overrides.set(`${r.feature_key}|${r.scope}|${r.scope_id || ''}|${r.product || ''}`, r);
  return { overrides, featureRows: new Map(featureRows.map((r) => [r.key, r])) };
}

test('feature resolution: default, global, product, plan, account, venue, user (most specific wins)', () => {
  const data = fakeData([
    { feature_key: 'recording', scope: 'global', scope_id: '', product: '', enabled: 1 },
    { feature_key: 'recording', scope: 'product', scope_id: 'com', product: 'com', enabled: 0 },
    { feature_key: 'recording', scope: 'plan', scope_id: 'free', enabled: 0 },
    { feature_key: 'recording', scope: 'venue', scope_id: '7', enabled: 1 },
    { feature_key: 'recording', scope: 'user', scope_id: '42', enabled: 0 },
  ]);
  assert.equal(features.resolvePure('recording', {}, data).enabled, true);
  assert.equal(features.resolvePure('recording', { product: 'com' }, data).enabled, false);
  assert.equal(features.resolvePure('recording', { plan: 'free' }, data).enabled, false);
  assert.equal(features.resolvePure('recording', { plan: 'free', venueId: 7 }, data).enabled, true, 'venue override beats plan');
  assert.equal(features.resolvePure('recording', { plan: 'pro', venueId: 8 }, data).enabled, true);
  assert.equal(features.resolvePure('recording', { plan: 'pro', userId: 42 }, data).enabled, false, 'user override beats all');
  const r = features.resolvePure('recording', { plan: 'pro', venueId: 7 }, data);
  assert.equal(r.source, 'venue:7');
  assert.ok(Array.isArray(r.layers));
});

test('feature resolution: env kill-switch always wins; unknown feature is off', () => {
  const data = fakeData([{ feature_key: 'videoMeetings', scope: 'global', scope_id: '', product: '', enabled: 1 }]);
  assert.equal(features.resolvePure('videoMeetings', {}, data).enabled, true);
  process.env.FEATURE_VIDEO_MEETINGS = 'false';
  try {
    const r = features.resolvePure('videoMeetings', {}, data);
    assert.equal(r.enabled, false);
    assert.match(r.source, /^env:/);
  } finally { delete process.env.FEATURE_VIDEO_MEETINGS; }
  assert.equal(features.resolvePure('nope', {}, data).enabled, false);
});

test('customDomains defaults off on Free and on for paid plans', () => {
  const entry = catalog.BY_KEY.get('customDomains');
  assert.equal(entry.planDefaults.free, false);
  assert.equal(entry.planDefaults.pro, true);
});

/* ---------------------------------------------------------------- permanent slugs */

test('slug normalisation and reserved routes', () => {
  assert.equal(slugs.normalizeSlug('Festival 2026!'), 'festival-2026');
  assert.equal(slugs.normalizeSlug('  Naija   Star  '), 'naija-star');
  assert.equal(slugs.normalizeSlug('Café'), 'cafe');
  for (const r of ['join', 'admin', 'dashboard', 'discover', 'login', 'signup', 'settings', 'api', 'assets', 'new', 'vaenue']) {
    assert.equal(slugs.isReserved(r), true, `${r} must be reserved`);
  }
  assert.equal(slugs.isReserved('festival'), false);
  assert.throws(() => slugs.validateBase('admin'), /reserved/);
  assert.throws(() => slugs.validateBase('a'), /at least 2/);
  assert.throws(() => slugs.validateBase('***'), /letters or numbers/);
  assert.equal(slugs.validateBase('Festival'), 'festival');
});

test('suffix allocation uses a short numeric suffix and stays within length', () => {
  const s = slugs.randomSuffix(() => 0.5);
  assert.match(s, /^[0-9]{4,5}$/);
  assert.ok(Number(s) >= slugs.SUFFIX_MIN && Number(s) <= slugs.SUFFIX_MAX);
  assert.match('festival-' + s, new RegExp(`^[a-z0-9-]{2,${slugs.MAX_LEN}}$`));
});

test('permanent slug migration exists for PostgreSQL and SQLite with a unique index', () => {
  const pg = read('src/features/vaenue/migrations/20261228090000_vaenue_platform.sql');
  const sq = read('migrations/sqlite/046_vaenue_platform.sql');
  for (const sql of [pg, sq]) {
    assert.match(sql, /ALTER TABLE venues ADD COLUMN[^\n]*permanent_slug/);
    assert.match(sql, /CREATE UNIQUE INDEX[^\n]*idx_venues_permanent_slug[^\n]*permanent_slug/i);
    assert.match(sql, /venue_slug_tombstones/);
    assert.match(sql, /feature_overrides/);
    assert.match(sql, /custom_domains/);
    assert.match(sql, /usage_records/);
    assert.match(sql, /api_keys/);
    assert.match(sql, /webhook_deliveries/);
  }
});

test('venue creation allocates a permanent slug and rename does not change it', () => {
  const data = read('src/features/venues/data.js');
  assert.match(data, /assignPermanentSlug\(row\.id, custom \|\| name\)/);
  assert.match(data, /permanentSlug: r\.permanent_slug/);
  const rename = /async function renameVenue[^\n]+/.exec(data)[0];
  assert.doesNotMatch(rename, /slug\s*=/, 'display-name change must not change the slug');
});

/* ---------------------------------------------------------------- custom domains */

test('domain normalisation accepts real domains and rejects platform or unsafe input', () => {
  assert.equal(domains.normalizeDomain('https://NaijaStar.com/festival'), 'naijastar.com');
  assert.equal(domains.normalizeDomain('www.naijastar.com'), 'naijastar.com');
  assert.throws(() => domains.normalizeDomain('vaenue.org'), /belongs to Vaenue/);
  assert.throws(() => domains.normalizeDomain('www.vaenue.org'), /belongs to Vaenue/);
  assert.throws(() => domains.normalizeDomain('vaenue.com'), /belongs to Vaenue/);
  assert.throws(() => domains.normalizeDomain('127.0.0.1'), /valid domain/);
  assert.throws(() => domains.normalizeDomain('not a domain'), /valid domain/);
  assert.equal(domains.normalizePath('festival'), '/festival');
  assert.equal(domains.normalizePath('/Festival/'), '/festival');
  assert.equal(domains.normalizePath(''), '/');
  assert.throws(() => domains.normalizePath('/join'), /reserved/);
});

test('host classification: platform vs commercial vs custom', () => {
  assert.equal(domains.hostKind('vaenue.org'), 'platform');
  assert.equal(domains.hostKind('www.vaenue.org'), 'platform');
  assert.equal(domains.hostKind('vaenue.com'), 'commercial');
  assert.equal(domains.hostKind('localhost:3000'), 'platform');
  assert.equal(domains.hostKind('naijastar.com'), 'custom');
});

test('DNS TXT verification: accepts the challenge value and rejects other records', async () => {
  const token = 'abc123';
  const ok = await domains.verifyTxt('naijastar.com', token, { resolveTxt: async (name) => {
    assert.equal(name, '_vaenue-challenge.naijastar.com');
    return [['vaenue-verify=abc123']];
  } });
  assert.equal(ok.ok, true);
  const raw = await domains.verifyTxt('naijastar.com', token, { resolveTxt: async () => [['abc123']] });
  assert.equal(raw.ok, true, 'raw token value is accepted');
  const bad = await domains.verifyTxt('naijastar.com', token, { resolveTxt: async () => [['something-else']] });
  assert.equal(bad.ok, false);
  const missing = await domains.verifyTxt('naijastar.com', token, { resolveTxt: async () => { const e = new Error('nope'); e.code = 'ENOTFOUND'; throw e; } });
  assert.equal(missing.ok, false);
  assert.equal(missing.error, 'ENOTFOUND');
});

test('custom domain resolver is alias-only and rejects unknown hosts', async () => {
  const src = read('src/features/vaenue/domains.js');
  assert.match(src, /if \(!row \|\| row\.status === 'removed'\) return \{ type: 'unknown'/);
  assert.match(src, /return \{ type: 'suspended', domain/);
  assert.match(src, /resolveHost\(req\.headers\.host|hostOf\(req\)/);
  const http = read('src/features/vaenue/http.js');
  assert.match(http, /if \(kind === 'custom'\)/);
  assert.match(http, /type === 'session' \|\| r\.type === 'app'\) return false/, 'custom-domain /join/:code uses the same session');
});

/* ---------------------------------------------------------------- developer platform */

test('API keys: format regex, hashed storage and scopes', () => {
  assert.equal(developer.KEY_RE.test('vn_1a2b3c4d_' + 'A'.repeat(32)), true);
  assert.equal(developer.KEY_RE.test('vn_short'), false);
  const src = read('src/features/vaenue/developer.js');
  assert.match(src, /sha256\(key\)/, 'only the hash is stored');
  assert.match(src, /timingSafeEqual/);
  assert.match(src, /revoked_at/);
  assert.ok(developer.SCOPES.includes('venues:write') && developer.SCOPES.includes('sessions:write') && developer.SCOPES.includes('webhooks:manage'));
  assert.throws(() => developer.requireScope({ scopes: ['venues:read'] }, 'venues:write'), /scope/);
  assert.doesNotThrow(() => developer.requireScope({ scopes: ['*'] }, 'venues:write'));
});

test('webhook signatures are deterministic HMAC-SHA256 and URL validation blocks plain http', () => {
  const sig = developer.signPayload('whsec_test', 1700000000, '{"a":1}');
  assert.match(sig, /^sha256=[0-9a-f]{64}$/);
  assert.equal(sig, developer.signPayload('whsec_test', 1700000000, '{"a":1}'));
  assert.notEqual(sig, developer.signPayload('whsec_other', 1700000000, '{"a":1}'));
  assert.equal(developer.validWebhookUrl('https://example.com/hook'), 'https://example.com/hook');
  assert.equal(developer.validWebhookUrl('http://example.com/hook'), null);
  assert.equal(developer.validWebhookUrl('http://127.0.0.1:9000/hook'), 'http://127.0.0.1:9000/hook');
  assert.equal(developer.validWebhookUrl('ftp://example.com'), null);
});

test('developer API routes are authenticated with API keys and scope-checked', () => {
  const src = read('src/features/vaenue/developer.js');
  assert.match(src, /SELECT id, name, prefix, scopes, revoked_at/);
  const routes = read('src/features/vaenue/routes.js');
  assert.match(routes, /requireScope\(k, 'sessions:write'\)/);
  assert.match(routes, /\/api\/v1\/sessions/);
  const httpRoutes = read('src/http/routes.js');
  assert.match(httpRoutes, /urlPath\.startsWith\('\/api\/v1\/'\)/);
});

/* ---------------------------------------------------------------- usage metering */

test('usage kinds, allowances and idempotent record contract', () => {
  for (const k of ['audio_participant_minutes', 'video_participant_minutes', 'screen_share_minutes', 'recording_minutes', 'storage_mb', 'transcription_minutes', 'ai_summary']) {
    assert.ok(usage.KINDS[k], `missing usage kind ${k}`);
  }
  for (const plan of ['free', 'pro', 'business', 'organisation']) {
    assert.ok(usage.DEFAULT_ALLOWANCES[plan], `missing allowances for ${plan}`);
    assert.ok(usage.DEFAULT_ALLOWANCES[plan].audio_participant_minutes > 0);
  }
  assert.ok(usage.DEFAULT_ALLOWANCES.pro.video_participant_minutes > usage.DEFAULT_ALLOWANCES.free.video_participant_minutes);
  const src = read('src/features/vaenue/usage.js');
  assert.match(src, /idempotency_key TEXT NOT NULL UNIQUE|ON CONFLICT \(idempotency_key\) DO NOTHING/);
  assert.match(src, /ON CONFLICT \(idempotency_key\) DO NOTHING/);
  assert.match(src, /usage_ledger/);
  assert.match(src, /monthStart/);
  assert.match(usage.monthStart(Date.UTC(2026, 11, 28)), /^2026-12-01T/);
});

/* ---------------------------------------------------------------- audio-first + homepage + static pages */

test('instant meeting is audio-first with optional audio + video and camera off', () => {
  const inst = read('public/js/instant.js');
  assert.match(inst, /media: 'audio'/, 'audio is the default');
  assert.match(inst, /Audio room/);
  assert.match(inst, /Audio \+ video/);
  assert.match(inst, /media: opts\.media/);
  const room = read('public/js/room/room.js');
  assert.match(room, /audioOnly = !!creating && this\.intent\?\.media === 'audio'/);
  assert.match(room, /cam = audience \|\| audioOnly \? false/);
  assert.match(room, /\/join\/' \+ fmtCode\(r\.code\)/);
  const routes = read('src/core/room-routes.js');
  assert.match(routes, /audioOnly: body\.media === 'audio'/);
  assert.match(routes, /if \(meeting\.audioOnly\) perms\.camera = false/);
  assert.match(routes, /if \(!runtimeFeatures\.videoMeetings\) perms\.camera = false/);
});

test('/join/:code route exists in the client router and join links use it', () => {
  const app = read('public/js/app.js');
  assert.ok(app.includes("[/^\\/join\\/([A-Za-z0-9-]{3,16})\\/?$/, () => import('./room/room.js'), 'code']"));
  const codes = read('src/lib/codes.js');
  assert.match(codes, /const codeLink = \(c\) => `\/join\/\$\{normCode\(c\)\}`/);
});

test('old link structures are removed: no root /<code> rooms and no /v/:slug venues', () => {
  const app = read('public/js/app.js');
  assert.doesNotMatch(app, /\/\^\\\/v\\\//, 'no /v/:slug route');
  assert.doesNotMatch(app, /\/\(\?:r\\\/\|j\\\/\)\?/, 'no legacy room-code route');
  assert.ok(app.includes("[/^\\/([A-Za-z0-9][A-Za-z0-9-]{1,39})\\/?$/, () => import('./pages/venue.js'), 'slug']"), 'venue page routes at /<slug>');
  const session = read('public/js/room/session.js');
  assert.match(session, /return '\/join\/' \+ fmtCode/);
  const event = read('public/js/pages/event.js');
  assert.match(event, /const roomPath = \(code\) => '\/join\/'/);
  const room = read('public/js/room/room.js');
  assert.doesNotMatch(room, /location\.origin \+ '\/' \+ fmtCode/);
  assert.match(room, /location\.origin \+ '\/join\/' \+ fmtCode/);
});

test('partial-phase work is wired: usage hooks, domain recheck, delivery log and embed SDK', () => {
  const usage = read('src/features/vaenue/usage.js');
  assert.match(usage, /async function requireAllowance/);
  const rec = read('src/features/recording/ws.js');
  assert.match(rec, /kind: 'recording_minutes'/);
  assert.match(rec, /hasAllowance\(ownerId, 'recording_minutes', 1\)/);
  const cap = read('src/features/captions/routes.js');
  assert.match(cap, /kind: 'transcription_minutes'/);
  const ai = read('src/features/ai/routes.js');
  assert.match(ai, /kind: kind === 'catchup' \? 'ai_summary' : 'ai_usage'/);
  assert.match(ai, /vaenueUsage\.requireAllowance/);
  const files = read('src/features/files/routes.js');
  assert.match(files, /kind: 'storage_mb'/);
  const dom = read('src/features/vaenue/domains.js');
  assert.match(dom, /async function recheckDomains/);
  assert.match(dom, /function startWorker/);
  assert.match(dom, /async function recentAudit/);
  const dev = read('src/features/vaenue/developer.js');
  assert.match(dev, /async function listDeliveries/);
  const routes = read('src/features/vaenue/routes.js');
  assert.match(routes, /\/api\/domains\/audit/);
  assert.match(routes, /\/api\/developer\/webhooks\/deliveries/);
  const page = read('public/js/pages/domains.js');
  assert.match(page, /\/api\/developer\/webhooks\/deliveries/);
  assert.match(page, /\/api\/domains\/audit/);
  const sdk = read('public/sdk/vaenue.js');
  assert.match(sdk, /VaenueClient/);
  assert.match(sdk, /data-vaenue-embed/);
  assert.match(sdk, /\/join\/.*\?embed=1/);
  const docs = read('public/developers.html');
  assert.match(docs, /sdk\/vaenue\.js/);
  assert.match(docs, /data-vaenue-embed/);
});

test('homepage is a minimal dictionary entry for vaenue with the join box, instant meeting and open venue', () => {
  const home = read('public/js/pages/home.js');
  // Headword kept as "vaenue", real dictionary senses, and a listen button that says "venue".
  assert.match(home, /'vaenue'/);
  assert.match(home, /DEFINITIONS/);
  assert.match(home, /Merriam-Webster/);
  assert.match(home, /vp-def-src-logo/);
  assert.match(home, /\/brand\/dict-merriam-webster\.svg/);
  assert.match(home, /\/brand\/dict-oxford\.png/);
  assert.match(home, /\/brand\/dict-cambridge\.png/);
  assert.match(home, /Oxford/);
  assert.match(home, /Cambridge Dictionary/);
  assert.match(home, /vp-say/);
  assert.match(home, /speak\('venue'/);
  assert.match(home, /vp-join-input/);
  assert.match(home, /\/create\?instant=1/);
  assert.match(home, /href: '\/venues'/);
  assert.match(home, /vp-footer/);
  // The eyebrow and the old marketing sections are gone.
  assert.doesNotMatch(home, /Venues · Sessions · Communities/);
  assert.doesNotMatch(home, /vp-eyebrow/);
  assert.doesNotMatch(home, /Developer infrastructure/);
  assert.doesNotMatch(home, /Free and premium/);
  assert.doesNotMatch(home, /See plans/);
});

test('dynamic top bar: defaults, validation, and admin wiring', () => {
  const topbar = require('../src/features/vaenue/topbar');
  assert.ok(topbar.DEFAULT_PAGES.length >= 10);
  const home = topbar.DEFAULT_PAGES.find((p) => p.key === 'home');
  assert.equal(home.mode, 'auth');
  assert.equal(home.match, '^/$');
  const discover = topbar.DEFAULT_PAGES.find((p) => p.key === 'discover');
  assert.equal(discover.mode, 'links');
  assert.ok(discover.trail.some((t) => t.label === 'Home'));
  assert.ok(discover.links.length > 0);
  const pages = topbar.normalizePages([
    { key: 'events', label: 'Events', match: '^/events', mode: 'search', trail: [{ label: 'Home', href: '/' }], links: [{ label: 'Bad', href: 'javascript:alert(1)' }] },
    { key: 'broken', label: 'Broken', match: '([' },
    { key: 'events', label: 'Duplicate key', match: '^/x' },
  ]);
  assert.equal(pages.length, 1);
  assert.equal(pages[0].mode, 'search');
  assert.deepEqual(pages[0].links, []);
  assert.equal(topbar.normalizePages([]), null);
  const app = read('public/js/app.js');
  assert.match(app, /\/admin\\\/topbar/);
  assert.match(app, /id: 'topcrumb'/);
  assert.doesNotMatch(app, /class: 'topnav'/);
  assert.doesNotMatch(app, /slot\.append\(h\('a', \{ class: 'btn sm primary', href: loginUrl/);
  const tb = read('public/js/topbar.js');
  assert.match(tb, /LOGGED_OUT_HIDDEN/);
  const admin = read('public/js/pages/admin-topbar.js');
  assert.match(admin, /\/api\/admin\/topbar/);
  const routes = read('src/features/vaenue/routes.js');
  assert.match(routes, /'\/api\/topbar'/);
});

test('commercial and developer static pages exist with the right roles', () => {
  const com = read('public/commercial.html');
  assert.match(com, /Premium services and billing/);
  assert.match(com, /vaenue\.org\/upgrade|vaenue\.org"/);
  const dev = read('public/developers.html');
  assert.match(dev, /\/api\/v1\/sessions/);
  assert.match(dev, /X-Vaenue-Signature/);
  assert.match(dev, /vaenue\.org/);
});

test('admin feature management and domain dashboard pages are routed', () => {
  const app = read('public/js/app.js');
  assert.match(app, /\/admin\\\/features/);
  assert.match(app, /\/domains\\\/\?\$/);
  assert.match(app, /\/usage\\\/\?\$/);
  const admin = read('public/js/pages/admin-features.js');
  assert.match(admin, /\/api\/admin\/features/);
  assert.match(admin, /scope: 'plan'/);
  const dom = read('public/js/pages/domains.js');
  assert.match(dom, /\/api\/domains/);
  assert.match(dom, /\/api\/developer\/keys/);
});
