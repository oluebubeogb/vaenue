// /admin/topbar: switch the per-page differentiator in the dynamic top bar (greeting,
// quick links, search, join code, or nothing) and add, remove or reorder page entries.
// Saved to app_settings through /api/admin/topbar.
import { icon } from '../icons.js';
import { h, api, toast, toastErr } from '../ui.js';
import { requireLogin } from '../app.js';

const pairLines = (list) => (list || []).map((l) => `${l.label} | ${l.href}`).join('\n');
function parsePairs(text, max) {
  return String(text || '').split('\n').map((line) => {
    const i = line.indexOf('|');
    if (i < 0) return null;
    return { label: line.slice(0, i).trim(), href: line.slice(i + 1).trim() };
  }).filter((x) => x && x.label && x.href).slice(0, max);
}
const field = (label, input, hint) => h('label', { class: 'col', style: { gap: '.25rem', fontSize: '.82rem', fontWeight: 600, color: 'var(--muted)', flex: '1 1 12rem', minWidth: 0 } },
  label, input, hint ? h('span', { class: 'tiny muted', style: { fontWeight: 400 } }, hint) : null);

export async function mount(view) {
  if (!requireLogin('Sign in to manage the top bar')) return;
  const wrap = h('div', { class: 'wrap col', style: { gap: '1rem', paddingBottom: '2rem' } });
  view.append(wrap);
  wrap.append(h('div', { class: 'row wrap gap-s', style: { justifyContent: 'space-between', alignItems: 'center' } },
    h('div', null,
      h('h1', { style: { margin: 0 } }, 'Top bar'),
      h('p', { class: 'muted small', style: { maxWidth: '70ch' } }, 'The top bar keeps the logo and name, then shows a breadcrumb and one differentiator for each page. Switch the differentiator or add a page entry here. Changes apply to everyone after saving.')),
    h('div', { class: 'row gap-s' },
      h('a', { class: 'btn ghost', href: '/admin/features', 'data-link': '' }, 'Feature switches'),
      h('a', { class: 'btn ghost', href: '/admin', 'data-link': '' }, 'Back to admin'))));

  const body = h('div', { class: 'col', style: { gap: '.8rem' } }, h('p', { class: 'muted small' }, 'Loading…'));
  wrap.append(body);

  let pages = [];
  let diffs = [];
  const diffSel = (value) => h('select', { class: 'input', 'aria-label': 'Differentiator' },
    ...diffs.map((d) => h('option', { value: d.id, selected: d.id === value }, d.label)));

  function card(p, i) {
    const labelIn = h('input', { class: 'input', value: p.label, oninput: (e) => { p.label = e.target.value; } });
    const matchIn = h('input', { class: 'input', value: p.match, oninput: (e) => { p.match = e.target.value; } });
    const modeIn = diffSel(p.mode);
    modeIn.onchange = () => { p.mode = modeIn.value; };
    const leadIn = h('input', { class: 'input', value: p.lead || '', placeholder: 'Optional text before the differentiator', oninput: (e) => { p.lead = e.target.value; } });
    const trailIn = h('textarea', { class: 'input', rows: 2, placeholder: 'Home | /\nDiscover | /discover', oninput: (e) => { p.trail = parsePairs(e.target.value, 6); } });
    trailIn.value = pairLines(p.trail);
    const linksIn = h('textarea', { class: 'input', rows: 3, placeholder: 'Live now | /discover?status=live\nCreate event | /create', oninput: (e) => { p.links = parsePairs(e.target.value, 8); } });
    linksIn.value = pairLines(p.links);
    const move = (d) => () => { const j = i + d; if (j < 0 || j >= pages.length) return; [pages[i], pages[j]] = [pages[j], pages[i]]; paint(); };
    return h('section', { class: 'card pad col', style: { gap: '.6rem' } },
      h('div', { class: 'row wrap gap-s', style: { alignItems: 'center' } },
        h('strong', null, p.label || p.key), h('code', { class: 'small' }, p.key),
        h('span', { class: 'grow' }),
        h('button', { class: 'btn sm ghost', type: 'button', title: 'Move up', 'aria-label': `Move ${p.key} up`, onclick: move(-1), html: icon('arrowUp', { size: 15 }) }),
        h('button', { class: 'btn sm ghost', type: 'button', title: 'Move down', 'aria-label': `Move ${p.key} down`, onclick: move(1), html: icon('arrowDown', { size: 15 }) }),
        h('button', { class: 'btn sm ghost', type: 'button', onclick: () => { pages.splice(i, 1); paint(); } }, 'Remove')),
      h('div', { class: 'row wrap gap-s', style: { gap: '.6rem' } },
        field('Page name', labelIn),
        field('Path pattern (regex)', matchIn, 'First match wins; entries are checked top to bottom.'),
        field('Differentiator', modeIn)),
      field('Lead text', leadIn),
      h('div', { class: 'row wrap gap-s', style: { gap: '.6rem', alignItems: 'flex-start' } },
        field('Breadcrumb ancestors (one per line: Label | /href)', trailIn),
        field('Quick links / actions (one per line: Label | /href)', linksIn)));
  }

  function addCard() {
    const f = {
      key: h('input', { class: 'input', placeholder: 'e.g. events' }),
      label: h('input', { class: 'input', placeholder: 'e.g. Events' }),
      match: h('input', { class: 'input', placeholder: 'e.g. ^/events' }),
      mode: diffSel('links'),
      trail: h('textarea', { class: 'input', rows: 2, placeholder: 'Home | /' }),
      links: h('textarea', { class: 'input', rows: 2, placeholder: 'Discover | /discover' }),
    };
    const add = h('button', { class: 'btn primary sm', type: 'button' }, 'Add page');
    add.onclick = () => {
      const key = f.key.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
      const label = f.label.value.trim();
      const match = f.match.value.trim();
      if (!key || !label || !match) return toast('Add a page key, name and path pattern', { icon: 'alert' });
      try { new RegExp(match); } catch { return toast('That path pattern is not a valid regex', { icon: 'alert' }); }
      if (pages.some((p) => p.key === key)) return toast('A page with that key already exists', { icon: 'alert' });
      pages = [{ key, label, match, mode: f.mode.value, lead: '', trail: parsePairs(f.trail.value, 6), links: parsePairs(f.links.value, 8) }, ...pages];
      paint();
    };
    return h('section', { class: 'card pad col', style: { gap: '.6rem' } },
      h('h2', { style: { margin: 0 } }, 'Add a page entry'),
      h('div', { class: 'row wrap gap-s', style: { gap: '.6rem' } },
        field('Page key', f.key), field('Page name', f.label), field('Path pattern (regex)', f.match), field('Differentiator', f.mode)),
      h('div', { class: 'row wrap gap-s', style: { gap: '.6rem', alignItems: 'flex-start' } },
        field('Breadcrumb ancestors (one per line: Label | /href)', f.trail), field('Quick links / actions (one per line: Label | /href)', f.links)),
      h('div', null, add));
  }

  function paint() {
    const save = h('button', { class: 'btn primary', type: 'button' }, 'Save changes');
    save.onclick = async () => {
      save.disabled = true;
      try {
        const r = await api('/api/admin/topbar', { method: 'PUT', body: { pages } });
        pages = r.pages || pages; diffs = r.differentiators || diffs;
        toast('Top bar saved', { icon: 'check' });
        paint();
      } catch (err) { toastErr(err); } finally { save.disabled = false; }
    };
    const reset = h('button', { class: 'btn ghost', type: 'button' }, 'Reset to defaults');
    reset.onclick = async () => {
      try {
        const r = await api('/api/admin/topbar/reset', { method: 'POST' });
        pages = r.pages || []; diffs = r.differentiators || diffs;
        toast('Top bar reset', { icon: 'check' });
        paint();
      } catch (err) { toastErr(err); }
    };
    body.replaceChildren(
      h('div', { class: 'row wrap gap-s', style: { justifyContent: 'space-between', alignItems: 'center' } },
        h('p', { class: 'muted small', style: { margin: 0, maxWidth: '60ch' } }, 'Breadcrumb lines read "Label | /href". A differentiator of "Automatic" shows the greeting on Home when signed out, and quick links elsewhere.'),
        h('div', { class: 'row gap-s' }, reset, save)),
      addCard(),
      ...pages.map(card));
  }

  try {
    const data = await api('/api/admin/topbar');
    pages = data.pages || []; diffs = data.differentiators || [];
    paint();
  } catch (err) {
    body.replaceChildren(h('p', { class: 'muted small' }, err.message || 'Could not load'));
  }
}

export const barPinned = null;
export function unmount() {}
