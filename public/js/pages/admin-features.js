// /admin/features: runtime feature switches with scopes and audit history.
import { icon } from '../icons.js';
import { h, api, toast, toastErr } from '../ui.js';
import { requireLogin } from '../app.js';

export async function mount(view) {
  if (!requireLogin('Sign in to manage feature switches')) return;
  const wrap = h('div', { class: 'wrap col', style: { gap: '1rem', paddingBottom: '2rem' } });
  view.append(wrap);
  wrap.append(h('div', { class: 'row wrap gap-s', style: { justifyContent: 'space-between', alignItems: 'center' } },
    h('div', null, h('h1', { style: { margin: 0 } }, 'Feature switches'), h('p', { class: 'muted small' }, 'Turn product capabilities on or off at global, product, plan, account, venue or user scope. Changes are enforced on the server and audited.')),
    h('div', { class: 'row gap-s' }, h('a', { class: 'btn ghost', href: '/admin/topbar', 'data-link': '' }, 'Top bar'), h('a', { class: 'btn ghost', href: '/admin', 'data-link': '' }, 'Back to admin'))));
  const body = h('div', { class: 'col', style: { gap: '.8rem' } }, h('p', { class: 'muted small' }, 'Loading…'));
  wrap.append(body);

  async function load() {
    let data;
    try { data = await api('/api/admin/features'); } catch (err) { body.replaceChildren(h('p', { class: 'muted small' }, err.message)); return; }
    const groups = new Map();
    for (const f of data.catalog) { const g = f.category || 'General'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(f); }
    const cards = [...groups.entries()].map(([cat, list]) => h('section', { class: 'card pad col', style: { gap: '.6rem' } },
      h('h2', { style: { margin: 0 } }, cat),
      ...list.map((f) => {
        const eff = f.effective || {};
        const globalOn = !!(eff.layers && eff.layers.length === 0 ? eff.enabled : (() => { const gl = (data.overrides || []).find((o) => o.featureKey === f.key && o.scope === 'global'); return gl && gl.enabled != null ? gl.enabled : f.default; })());
        const toggle = h('button', { class: `btn sm ${globalOn ? 'ghost' : 'primary'}`, type: 'button', onclick: async () => {
          try {
            await api(`/api/admin/features/${f.key}`, { method: 'PUT', body: { scope: 'global', enabled: !globalOn } });
            toast(`${f.name} ${globalOn ? 'disabled' : 'enabled'}`, { icon: 'check' });
            await load();
          } catch (err) { toastErr(err); }
        } }, globalOn ? 'On · turn off' : 'Off · turn on');
        const planSel = h('select', { class: 'input', 'aria-label': `Plan scope for ${f.name}` }, ...['', 'free', 'pro', 'business', 'organisation'].map((p) => h('option', { value: p }, p ? p[0].toUpperCase() + p.slice(1) : 'Choose scope…')));
        const enabledSel = h('select', { class: 'input', 'aria-label': `Enabled for ${f.name}` }, h('option', { value: 'on' }, 'Enabled'), h('option', { value: 'off' }, 'Disabled'), h('option', { value: 'clear' }, 'Clear override'));
        const applyBtn = h('button', { class: 'btn sm', type: 'button' }, 'Apply');
        applyBtn.onclick = async () => {
          try {
            if (!planSel.value) return toast('Pick a scope first', { icon: 'alert' });
            if (enabledSel.value === 'clear') await api('/api/admin/features/reset', { method: 'POST', body: { key: f.key, scope: 'plan', scopeId: planSel.value } });
            else await api(`/api/admin/features/${f.key}`, { method: 'PUT', body: { scope: 'plan', scopeId: planSel.value, enabled: enabledSel.value === 'on' } });
            toast('Saved', { icon: 'check' });
            await load();
          } catch (err) { toastErr(err); }
        };
        const planOverrides = (data.overrides || []).filter((o) => o.featureKey === f.key && o.scope === 'plan');
        const otherOverrides = (data.overrides || []).filter((o) => o.featureKey === f.key && o.scope !== 'plan' && o.scope !== 'global');
        return h('div', { class: 'col', style: { gap: '.35rem', padding: '.6rem 0', borderTop: '1px solid color-mix(in srgb, currentColor 10%, transparent)' } },
          h('div', { class: 'row wrap gap-s', style: { alignItems: 'center' } },
            h('strong', null, f.name), h('code', { class: 'small' }, f.key),
            h('span', { class: `chip ${eff.enabled ? 'ok' : 'warn'}` }, `Effective: ${eff.enabled ? 'on' : 'off'} (${eff.source || 'catalog'})`),
            f.planDefaults ? h('span', { class: 'muted small' }, 'Plan default: ' + Object.entries(f.planDefaults).map(([k, v]) => `${k} ${v ? 'on' : 'off'}`).join(', ')) : null),
          h('p', { class: 'muted small', style: { margin: 0 } }, f.description || ''),
          h('div', { class: 'row wrap gap-s', style: { alignItems: 'center' } }, toggle, planSel, enabledSel, applyBtn),
          planOverrides.length ? h('div', { class: 'small muted' }, 'Plan overrides: ' + planOverrides.map((o) => `${o.scopeId}=${o.enabled == null ? 'inherit' : (o.enabled ? 'on' : 'off')}`).join(', ')) : null,
          otherOverrides.length ? h('div', { class: 'small muted' }, 'Other overrides: ' + otherOverrides.map((o) => `${o.scope}${o.scopeId ? ':' + o.scopeId : ''}=${o.enabled == null ? 'inherit' : (o.enabled ? 'on' : 'off')}`).join(', ')) : null);
      })));
    const audit = h('section', { class: 'card pad col', style: { gap: '.4rem' } },
      h('h2', { style: { margin: 0 } }, 'Audit history'),
      ...((data.audit || []).slice(0, 30).map((a) => h('div', { class: 'small', style: { display: 'flex', gap: '.5rem', flexWrap: 'wrap' } },
        h('span', { html: icon('shield', { size: 13 }) }), h('strong', null, a.action), h('span', { class: 'muted' }, `${a.targetType || ''} ${a.targetId || ''}`), h('span', { class: 'muted' }, String(a.at || '').slice(0, 19).replace('T', ' '))))),
      (data.audit || []).length ? null : h('p', { class: 'muted small' }, 'No changes yet.'));
    body.replaceChildren(...cards, audit);
  }
  await load();
}

export const barPinned = null;
export function unmount() {}
