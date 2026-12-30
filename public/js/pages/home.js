// Homepage: minimal dictionary-style entry for "vaenue" (from "venue"), the join code box,
// instant meeting and open venue. The command bar (global) and footer stay. No other sections.
import { icon } from '../icons.js';
import { h, toast } from '../ui.js';
import { navigate, parseCode } from '../app.js';

export const IPA = '/ˈvɛnjuː/';

/** Real dictionary senses of "venue", with the headword kept as "vaenue". */
export const DEFINITIONS = [
  { text: 'the place where an organized event, meeting, performance, or trial takes place', source: 'Merriam-Webster', logo: '/brand/dict-merriam-webster.svg' },
  { text: 'the place where people gather for a concert, play, or other public event', source: 'Oxford', logo: '/brand/dict-oxford.png' },
  { text: 'the place where a public event or meeting happens', source: 'Cambridge Dictionary', logo: '/brand/dict-cambridge.png' },
];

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

let rotateTimer = null;

export async function mount(view) {
  document.body.dataset.page = 'home';
  const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const codeIn = h('input', { class: 'vp-join-input', placeholder: 'Enter a code, e.g. y5yi87', maxlength: 12, 'aria-label': 'Join code', autocapitalize: 'none', autocomplete: 'off', spellcheck: 'false' });
  const joinGo = () => { const c = parseCode(codeIn.value); if (c) navigate(`/join/${c}`); else codeIn.focus(); };
  codeIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') joinGo(); });

  // Pronounce "venue" (the word behind the name) with the browser voice.
  const say = h('button', {
    class: 'vp-say', type: 'button', 'aria-label': 'Listen to how to say vaenue', 'data-tip': 'Listen',
    html: icon('volume', { size: 24 }),
  });
  say.onclick = async () => {
    try {
      const tts = await import('../tts.js');
      const r = tts.speak('venue', { lang: 'en-US', rate: 0.85 });
      if (!r || !r.ok) { toast('Pronunciation is not available in this browser', { icon: 'info' }); return; }
      say.classList.remove('playing'); void say.offsetWidth; say.classList.add('playing');
      setTimeout(() => say.classList.remove('playing'), 900);
    } catch { toast('Pronunciation is not available in this browser', { icon: 'info' }); }
  };

  // Rotating definition: "A vaenue is <sense>." with its dictionary source.
  let idx = 0;
  const def = h('p', { class: 'vp-def', role: 'status', 'aria-live': 'polite', title: 'Click for the next definition' });
  function paintDef(i, animate) {
    idx = ((i % DEFINITIONS.length) + DEFINITIONS.length) % DEFINITIONS.length;
    const d = DEFINITIONS[idx];
    const fill = () => {
      def.replaceChildren(
        'A ', h('strong', null, 'vaenue'), ' is ',
        h('mark', { class: 'vp-def-hl' }, d.text),
        ' ',
        h('span', { class: 'vp-def-src' }, h('img', { class: 'vp-def-src-logo', src: d.logo, alt: '', width: 22, height: 22, loading: 'lazy' }), d.source));
    };
    if (!animate || reduceMotion()) { fill(); return; }
    def.classList.remove('in');
    def.classList.add('out');
    setTimeout(() => { fill(); def.classList.remove('out'); void def.offsetWidth; def.classList.add('in'); }, 550);
  }
  paintDef(0, false);
  def.addEventListener('click', () => paintDef(idx + 1, true));
  rotateTimer = setInterval(() => paintDef(idx + 1, true), 6000);

  const hero = h('section', { class: 'vp-hero vp-dict' },
    h('div', { class: 'vp-wrap' },
      h('div', { class: 'vp-word' },
        say,
        h('div', { class: 'vp-word-txt' },
          h('h1', { class: 'vp-headword' }, 'vaenue'),
          h('span', { class: 'vp-ipa' }, IPA))),
      def,
      h('div', { class: 'vp-join-row' },
        h('div', { class: 'vp-join' }, h('span', { class: 'vp-join-ic', html: icon('hash', { size: 18 }) }), codeIn,
          h('button', { class: 'btn primary', type: 'button', onclick: joinGo }, 'Join')),
        h('div', { class: 'vp-hero-cta' },
          h('a', { class: 'btn primary', href: '/create?instant=1', 'data-link': '' }, 'Instant meeting'),
          h('a', { class: 'btn ghost', href: '/venues', 'data-link': '' }, 'Open a venue')))));

  view.append(h('div', { class: 'vp-home' }, hero, footer()));
}

export const barPinned = null;
export function unmount() {
  clearInterval(rotateTimer); rotateTimer = null;
  if (document.body.dataset.page === 'home') delete document.body.dataset.page;
}
