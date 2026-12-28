// Homepage: product-led landing for Vaenue. Venues, audio-first sessions, communities,
// developer infrastructure and free/premium options. Distinct from the workspace and discovery.
import { icon } from '../icons.js';
import { h } from '../ui.js';
import { state, navigate, parseCode } from '../app.js';

const feature = (ic, title, text) => h('article', { class: 'vp-feat' },
  h('span', { class: 'vp-feat-ic', html: icon(ic, { size: 20 }) }),
  h('h3', null, title),
  h('p', null, text));

const step = (n, title, text) => h('li', { class: 'vp-step' },
  h('span', { class: 'vp-step-n' }, String(n)), h('div', null, h('strong', null, title), h('p', null, text)));

function footer() {
  const col = (title, links) => h('div', { class: 'vp-foot-col' },
    h('strong', null, title),
    ...links.map(([label, href]) => h('a', { href, 'data-link': href.startsWith('/') ? '' : undefined }, label)));
  return h('footer', { class: 'vp-footer' },
    h('div', { class: 'vp-wrap vp-foot-grid' },
      h('div', { class: 'vp-foot-brand' },
        h('a', { class: 'vp-brand', href: '/', 'data-link': '' }, h('img', { src: '/brand/logo.svg', width: 28, height: 28, alt: '' }), 'Vaenue'),
        h('p', null, 'One platform for venues, meetings and the communities around them.')),
      col('Product', [['Venues', '/venues'], ['Discover', '/discover'], ['Start a session', '/create?instant=1'], ['Books', '/books']]),
      col('Developers', [['Developer docs', '/developers'], ['API keys', '/domains#developer'], ['Usage', '/usage']]),
      col('Company', [['Pricing', '/upgrade'], ['Billing', '/billing'], ['Privacy', '/privacy'], ['Terms', '/terms'], ['Support', '/supports']])),
    h('div', { class: 'vp-wrap vp-foot-note' }, '© Vaenue · vaenue.org'));
}

export async function mount(view) {
  document.body.dataset.page = 'home';
  const codeIn = h('input', { class: 'vp-join-input', placeholder: 'Enter a code, e.g. y5yi87', maxlength: 12, 'aria-label': 'Join code', autocapitalize: 'none', autocomplete: 'off', spellcheck: 'false' });
  const joinGo = () => { const c = parseCode(codeIn.value); if (c) navigate(`/join/${c}`); else codeIn.focus(); };
  codeIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') joinGo(); });

  const hello = state.user ? `Welcome back, ${(state.user.displayName || state.user.username || '').split(' ')[0]}` : 'A place for people to come together.';
  const sub = state.user
    ? 'Create a venue, start an audio room in seconds, or connect a custom domain to your community.'
    : 'Create venues, host conversations and build connected experiences. Audio-first meetings for churches, communities, conferences, classes and teams.';

  const hero = h('section', { class: 'vp-hero' },
    h('div', { class: 'vp-wrap' },
      h('span', { class: 'vp-eyebrow', html: icon('radio', { size: 15 }) + '<span>Venues · Sessions · Communities</span>' }),
      h('h1', null, hello),
      h('p', { class: 'vp-lead' }, sub),
      h('div', { class: 'vp-join-row' },
        h('div', { class: 'vp-join' }, h('span', { class: 'vp-join-ic', html: icon('hash', { size: 18 }) }), codeIn,
          h('button', { class: 'btn primary', type: 'button', onclick: joinGo }, 'Join')),
        h('div', { class: 'vp-hero-cta' },
          h('a', { class: 'btn primary', href: '/create?instant=1', 'data-link': '' }, 'Start an audio room'),
          h('a', { class: 'btn ghost', href: '/venues', 'data-link': '' }, 'Open a venue'),
          h('a', { class: 'btn ghost', href: '/upgrade', 'data-link': '' }, 'See plans')))));

  const pillars = h('section', { class: 'vp-sec' },
    h('div', { class: 'vp-wrap' },
      h('span', { class: 'vp-kicker' }, 'How Vaenue works'),
      h('h2', null, 'Venues are the home. Sessions are what happens inside.'),
      h('div', { class: 'vp-grid-3' },
        feature('door', 'Venues', 'A permanent space with its own address, members and history. Every venue keeps a permanent vaenue.org link that never changes, even if its name does.'),
        feature('zap', 'Sessions', 'Instant or scheduled meetings inside a venue or on their own. Join from a link at /join/:code on any phone or laptop — no app to install.'),
        feature('users', 'Communities', 'Churches, schools, organisations and developer products run on one shared venue and meeting infrastructure.'))));

  const audio = h('section', { class: 'vp-sec vp-sec-alt' },
    h('div', { class: 'vp-wrap vp-split' },
      h('div', null,
        h('span', { class: 'vp-kicker' }, 'Audio-first'),
        h('h2', null, 'Reliable voice by default. Video when you need it.'),
        h('p', null, 'An instant session starts as an audio room — mic on, camera off, low bandwidth. Switch to audio + video only when the room needs it. Screen share, chat, polls, Q&A and captions are all still there.'),
        h('a', { class: 'btn primary', href: '/create?instant=1', 'data-link': '' }, 'Start an audio room')),
      h('ol', { class: 'vp-steps' },
        step(1, 'Audio room', 'The default. Great on weak networks and small phones.'),
        step(2, 'Audio + video', 'Camera stays off until someone turns it on.'),
        step(3, 'Metered fairly', 'Audio minutes are included on Free. Video, recording and AI draw from clear monthly allowances.')))));

  const orgs = h('section', { class: 'vp-sec' },
    h('div', { class: 'vp-wrap' },
      h('span', { class: 'vp-kicker' }, 'For organisations'),
      h('h2', null, 'One venue, many doors.'),
      h('p', { class: 'vp-lead-sm' }, 'Keep your vaenue.org address forever, and optionally connect a domain you already own — like naijastar.com/festival — as a branded entry point to the same venue, members and sessions.'),
      h('div', { class: 'vp-grid-3' },
        feature('globe', 'Permanent fallback address', 'Every venue gets a stable vaenue.org/<slug> link. Custom domains are additions, never replacements.'),
        feature('crown', 'Premium when you are ready', 'Subscriptions, invoices and usage live on the commercial channel; the venue stays on the shared platform.'),
        feature('shield', 'Admin control over everything', 'Every capability has a runtime switch with global, product, plan, venue and user scopes — enforced on the server.'))));

  const dev = h('section', { class: 'vp-sec vp-sec-alt' },
    h('div', { class: 'vp-wrap vp-split' },
      h('div', null,
        h('span', { class: 'vp-kicker' }, 'Developer infrastructure'),
        h('h2', null, 'Build on venues, sessions and attendance.'),
        h('p', null, 'Create API keys in your dashboard, then create venues and sessions over a documented REST API. Signed webhooks tell your app when sessions start and end, and usage endpoints show what your account is using.'),
        h('a', { class: 'btn', href: '/developers' }, 'Read the API docs')),
      h('pre', { class: 'vp-code', 'aria-label': 'Example API call' },
        h('code', null, `curl -X POST https://vaenue.org/api/v1/sessions \\
  -H "Authorization: Bearer vn_…" \\
  -H "Content-Type: application/json" \\
  -d '{"name":"Sunday service","media":"audio"}'

# → { "code": "k4m2p9", "media": "audio",
#     "joinUrl": "https://vaenue.org/join/k4m2p9" }`))));

  const pricing = h('section', { class: 'vp-sec' },
    h('div', { class: 'vp-wrap vp-pricing' },
      h('div', null,
        h('span', { class: 'vp-kicker' }, 'Free and premium'),
        h('h2', null, 'Start free. Upgrade when your rooms grow.'),
        h('p', null, 'Free includes audio-first rooms, one venue, chat, polls and Q&A. Paid plans add more venues, video allowances, custom domains, branding, analytics and storage. No surprise charges: you can see your usage at any time.')),
      h('div', { class: 'vp-price-cards' },
        h('div', { class: 'vp-price' }, h('strong', null, 'Free'), h('p', null, 'Audio rooms, 1 venue, core tools.'), h('a', { class: 'btn', href: '/signup', 'data-link': '' }, 'Create an account')),
        h('div', { class: 'vp-price vp-price-hi' }, h('strong', null, 'Pro & Business'), h('p', null, 'More venues and video, custom domains, branding and analytics.'), h('a', { class: 'btn primary', href: '/upgrade', 'data-link': '' }, 'Compare plans')),
        h('div', { class: 'vp-price' }, h('strong', null, 'Organisation'), h('p', null, 'Large organisations, teams, storage and support.'), h('a', { class: 'btn', href: '/upgrade', 'data-link': '' }, 'See details')))));

  view.append(h('div', { class: 'vp-home' }, hero, pillars, audio, orgs, dev, pricing, footer()));
}

export const barPinned = null;
export function unmount() {
  if (document.body.dataset.page === 'home') delete document.body.dataset.page;
}
