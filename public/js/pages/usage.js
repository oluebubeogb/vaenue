// /usage: my usage this month against plan allowances, with upgrade prompts.
import { icon } from '../icons.js';
import { h, api, toastErr } from '../ui.js';
import { requireLogin } from '../app.js';

export async function mount(view) {
  if (!requireLogin('Sign in to see your usage')) return;
  const wrap = h('div', { class: 'wrap col', style: { gap: '1rem', paddingBottom: '2rem' } });
  view.append(wrap);
  wrap.append(h('div', { class: 'row wrap gap-s', style: { justifyContent: 'space-between', alignItems: 'center' } },
    h('div', null, h('h1', { style: { margin: 0 } }, 'Usage'), h('p', { class: 'muted small' }, 'What you have used this month and what your plan includes.')),
    h('a', { class: 'btn primary', href: '/upgrade', 'data-link': '' }, 'Compare plans')));
  const body = h('div', { class: 'col', style: { gap: '.6rem' } }, h('p', { class: 'muted small' }, 'Loading…'));
  wrap.append(body);
  let data;
  try { data = await api('/api/usage'); } catch (err) { body.replaceChildren(h('p', { class: 'muted small' }, err.message)); toastErr(err); return; }
  const plan = h('div', { class: 'card pad row wrap gap-s', style: { alignItems: 'center' } },
    h('span', { class: 'ico-tile', html: icon('chart', { size: 18 }) }),
    h('div', { class: 'grow' }, h('strong', null, 'Current plan: ' + data.plan[0].toUpperCase() + data.plan.slice(1)), h('div', { class: 'muted small' }, 'Counted from ' + String(data.monthStart || '').slice(0, 10) + '. Audio minutes, video, screen share, recording, storage, transcription and AI are tracked separately.')),
    data.restricted ? h('a', { class: 'btn primary', href: '/upgrade', 'data-link': '' }, 'Upgrade for more') : null);
  const rows = (data.lines || []).map((l) => {
    const pct = l.included ? Math.min(100, Math.round((l.used / l.included) * 100)) : 0;
    return h('div', { class: 'card pad col', style: { gap: '.35rem' } },
      h('div', { class: 'row wrap gap-s', style: { justifyContent: 'space-between' } },
        h('strong', null, l.label),
        h('span', { class: 'small muted' }, l.included == null ? `${l.used} ${l.unit} used` : `${l.used} / ${l.included} ${l.unit}${l.over ? ' · limit reached' : ''}`)),
      l.included == null ? null : h('div', { style: { height: '6px', borderRadius: '999px', background: 'color-mix(in srgb, currentColor 12%, transparent)', overflow: 'hidden' } },
        h('i', { style: { display: 'block', height: '100%', width: pct + '%', background: l.over ? 'var(--danger, #dc2626)' : 'var(--accent, #003EA8)' } })),
      l.over && l.kind === 'video_participant_minutes' ? h('div', { class: 'small' }, h('a', { href: '/upgrade', 'data-link': '' }, 'Upgrade for more video minutes')) : null);
  });
  body.replaceChildren(plan, ...rows);
}

export const barPinned = null;
export function unmount() {}
