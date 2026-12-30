/**
 * Server-rendered public venue page. Used for permanent vaenue.org/<slug> addresses and
 * for validated custom-domain aliases (same venue record, same content).
 */
const config = require('../../config');

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function platformBase() {
  return (config.PUBLIC_URL || 'https://vaenue.org').replace(/\/+$/, '');
}

/**
 * venue: row with id, name, slug, permanent_slug, code, opened_at, brand_*; brand: { about, accent }
 * meetings: recent rows [{name, started_at, ended_at}]
 * opts: { canonicalUrl, host, customDomain, basePath }
 */
function renderVenuePage({ venue, brand = {}, meetings = [], opts = {} }) {
  const base = platformBase();
  const perm = venue.permanent_slug || venue.slug;
  const canonical = opts.canonicalUrl || `${base}/${encodeURIComponent(perm)}`;
  const fallback = `${base}/${encodeURIComponent(perm)}`;
  const open = !!venue.opened_at;
  const joinPath = opts.basePath ? `${opts.basePath.replace(/\/+$/, '')}/join/${venue.code}` : `/join/${venue.code}`;
  const title = `${venue.name} · Vaenue`;
  const about = brand.about || 'A venue on Vaenue.';
  const accent = brand.accent || '#003EA8';
  const meetingRows = meetings.length
    ? `<ul class="list">${meetings.map((m) => `<li><strong>${esc(m.name || 'Session')}</strong><span>${esc(String(m.started_at || '').slice(0, 16).replace('T', ' '))}${m.ended_at ? '' : ' · live'}</span></li>`).join('')}</ul>`
    : '<p class="muted">No sessions yet. Join the room to start one.</p>';
  const aliasNote = opts.customDomain
    ? `<p class="note">Also at <a href="${esc(fallback)}">${esc(fallback)}</a> — this is the permanent Vaenue address.</p>`
    : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(about).slice(0, 160)}">
<link rel="canonical" href="${esc(canonical)}">
<link rel="icon" href="/brand/logo.svg" type="image/svg+xml">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(about).slice(0, 160)}">
<meta property="og:url" content="${esc(canonical)}">
<style>
  :root { color-scheme: light dark; --accent: ${esc(accent)}; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; background: #f7f8fb; color: #0b1220; }
  header svg { color: var(--accent); }
  @media (prefers-color-scheme: dark) { body { background: #0a0d14; color: #eef2ff; } header svg { color: #fff; } }
  header { padding: 1rem 1.5rem; display: flex; align-items: center; gap: .6rem; font-weight: 700; }
  header a { display: inline-flex; align-items: center; gap: .5rem; color: inherit; text-decoration: none; }
  main { max-width: 820px; margin: 2rem auto 4rem; padding: 0 1.25rem; }
  .eyebrow { text-transform: uppercase; letter-spacing: .12em; font-size: .75rem; color: var(--accent); font-weight: 700; }
  h1 { font-size: clamp(2rem, 5vw, 3.25rem); line-height: 1.05; margin: .5rem 0 1rem; }
  p { line-height: 1.6; }
  .muted { opacity: .7; }
  .note { font-size: .9rem; opacity: .8; margin-top: 1.2rem; }
  .cta { display: inline-block; background: var(--accent); color: #fff; padding: .8rem 1.3rem; border-radius: 999px; text-decoration: none; font-weight: 700; }
  .chip { display: inline-block; font-size: .78rem; font-weight: 700; padding: .25rem .6rem; border-radius: 999px; background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent); margin-left: .5rem; }
  section { margin-top: 2.5rem; }
  .list { list-style: none; padding: 0; margin: 0; display: grid; gap: .6rem; }
  .list li { display: flex; justify-content: space-between; gap: 1rem; padding: .8rem 1rem; border-radius: 12px; background: color-mix(in srgb, currentColor 5%, transparent); }
  .list span { opacity: .7; font-size: .85rem; }
</style>
</head>
<body>
<header><a href="/"><svg width="35" height="28" viewBox="0 0 123.30732 98.544662" role="img" aria-label="Vaenue"><g transform="translate(-26.69735,-109.14264)" fill="currentColor"><path d="m 131.77337,109.1551 c -4.45664,-0.19894 -8.86731,1.99106 -11.33574,6.09782 l -30.671531,51.02841 11.504731,19.14043 c 3.59046,5.97347 1.67245,13.67258 -4.301036,17.26303 l -6.193421,3.72277 c -0.08961,0.0539 -0.179388,0.10623 -0.269751,0.15761 5.727388,2.5406 12.542978,0.48207 15.857448,-5.03225 l 41.83156,-69.59523 c 3.59044,-5.97347 1.67243,-13.6731 -4.30103,-17.26355 l -6.19342,-3.72277 c -1.86671,-1.12201 -3.90206,-1.70585 -5.92781,-1.79627 z"/><path d="m 44.928524,109.1985 c -2.025748,0.0904 -4.060579,0.67478 -5.927287,1.79679 l -6.19342,3.72277 c -5.973467,3.59045 -7.891994,11.28956 -4.301547,17.26303 l 41.831556,69.59575 c 3.590447,5.97347 11.290078,7.892 17.263545,4.30155 l 6.193421,-3.72277 c 5.973467,-3.59045 7.891478,-11.28956 4.301029,-17.26303 L 56.264266,115.29684 c -2.468433,-4.10676 -6.879098,-6.29727 -11.335742,-6.09834 z"/></g></svg>Vaenue</a></header>
<main>
  <div class="eyebrow">Venue ${open ? '<span class="chip">Live now</span>' : ''}</div>
  <h1>${esc(venue.name)}</h1>
  <p>${esc(about)}</p>
  <p><a class="cta" href="${esc(joinPath)}">${open ? 'Join the room' : 'Open the room'}</a></p>
  ${opts.customDomain ? aliasNote : ''}
  <section>
    <h2>Recent sessions</h2>
    ${meetingRows}
  </section>
</main>
</body>
</html>`;
}

function renderMessagePage(title, message, status = 404) {
  return {
    status,
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} · Vaenue</title><link rel="icon" href="/brand/logo.svg" type="image/svg+xml"><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:ui-sans-serif,system-ui,sans-serif;background:#f7f8fb;color:#0b1220;text-align:center;padding:1.5rem}a{color:#003EA8}main svg{width:55px;height:auto;display:block;margin:0 auto .4rem;color:#003EA8}</style></head><body><main><svg viewBox="0 0 123.30732 98.544662" role="img" aria-label="Vaenue"><g transform="translate(-26.69735,-109.14264)" fill="currentColor"><path d="m 131.77337,109.1551 c -4.45664,-0.19894 -8.86731,1.99106 -11.33574,6.09782 l -30.671531,51.02841 11.504731,19.14043 c 3.59046,5.97347 1.67245,13.67258 -4.301036,17.26303 l -6.193421,3.72277 c -0.08961,0.0539 -0.179388,0.10623 -0.269751,0.15761 5.727388,2.5406 12.542978,0.48207 15.857448,-5.03225 l 41.83156,-69.59523 c 3.59044,-5.97347 1.67243,-13.6731 -4.30103,-17.26355 l -6.19342,-3.72277 c -1.86671,-1.12201 -3.90206,-1.70585 -5.92781,-1.79627 z"/><path d="m 44.928524,109.1985 c -2.025748,0.0904 -4.060579,0.67478 -5.927287,1.79679 l -6.19342,3.72277 c -5.973467,3.59045 -7.891994,11.28956 -4.301547,17.26303 l 41.831556,69.59575 c 3.590447,5.97347 11.290078,7.892 17.263545,4.30155 l 6.193421,-3.72277 c 5.973467,-3.59045 7.891478,-11.28956 4.301029,-17.26303 L 56.264266,115.29684 c -2.468433,-4.10676 -6.879098,-6.29727 -11.335742,-6.09834 z"/></g></svg><h1>${esc(title)}</h1><p>${esc(message)}</p><p><a href="${esc(platformBase())}">Go to Vaenue</a></p></main></body></html>`,
  };
}

module.exports = { renderVenuePage, renderMessagePage, esc, platformBase };
