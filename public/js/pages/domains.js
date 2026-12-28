// /domains: custom-domain management (premium) and the developer dashboard (API keys, webhooks).
import { icon } from '../icons.js';
import { h, api, toast, toastErr, confirmDlg } from '../ui.js';
import { state, requireLogin } from '../app.js';

const pill = (text, cls = '') => h('span', { class: `chip ${cls}` }, text);
const STATUS_LABEL = {
  pending_setup: 'Pending setup', awaiting_verification: 'Awaiting verification', verified: 'Verified',
  provisioning_certificate: 'Provisioning certificate', active: 'Active', suspended: 'Paused — renewal needed',
  dns_misconfigured: 'DNS not found yet', certificate_error: 'Certificate error', removed: 'Removed',
};

export async function mount(view) {
  if (!requireLogin('Sign in to manage custom domains')) return;
  const wrap = h('div', { class: 'wrap col', style: { gap: '1.2rem', paddingBottom: '2rem' } });
  view.append(wrap);
  wrap.append(h('div', { class: 'row wrap gap-s', style: { justifyContent: 'space-between', alignItems: 'center' } },
    h('div', null, h('h1', { style: { margin: 0 } }, 'Custom domains'), h('p', { class: 'muted small' }, 'Connect a domain you own as a branded entry point to one of your venues. Your permanent vaenue.org address always keeps working.')),
    h('a', { class: 'btn ghost', href: '/venues', 'data-link': '' }, 'My venues')));

  /* ---------------- custom domains ---------------- */
  const listBox = h('div', { class: 'col', style: { gap: '.7rem' } }, h('p', { class: 'muted small' }, 'Loading…'));
  const venues = (await api('/api/venues').catch(() => ({ venues: [] }))).venues || [];
  const venueSel = h('select', { class: 'input', 'aria-label': 'Venue' }, ...venues.map((v) => h('option', { value: v.id }, `${v.name} (${v.permanentSlug || v.slug})`)));
  const domIn = h('input', { class: 'input', placeholder: 'naijastar.com', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Domain' });
  const pathIn = h('input', { class: 'input', placeholder: '/festival (optional)', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Venue path' });
  const addBtn = h('button', { class: 'btn primary', type: 'submit' }, 'Connect domain');
  const form = h('form', { class: 'card pad col', style: { gap: '.7rem' } },
    h('strong', null, 'Connect a domain'), h('p', { class: 'muted small' }, 'Paid plans include custom domains. After adding, create the DNS TXT record shown below, then press Verify.'),
    h('div', { class: 'row wrap gap-s' }, h('label', { class: 'field grow' }, h('span', { class: 'lbl' }, 'Venue'), venueSel),
      h('label', { class: 'field grow' }, h('span', { class: 'lbl' }, 'Domain'), domIn), h('label', { class: 'field grow' }, h('span', { class: 'lbl' }, 'Path'), pathIn)), addBtn);
  form.onsubmit = async (e) => {
    e.preventDefault();
    addBtn.disabled = true;
    try {
      await api('/api/domains', { method: 'POST', body: { domain: domIn.value.trim(), venueId: Number(venueSel.value), path: pathIn.value.trim() || undefined } });
      domIn.value = ''; pathIn.value = '';
      toast('Domain added. Add the TXT record, then verify.', { icon: 'check' });
      await load();
    } catch (err) { toastErr(err); } finally { addBtn.disabled = false; }
  };

  async function load() {
    let data;
    try { data = await api('/api/domains'); } catch (err) {
      listBox.replaceChildren(err.status === 403 ? h('div', { class: 'card pad row wrap', style: { gap: '.8rem' } }, h('span', { class: 'ico-tile', html: icon('crown', { size: 18 }) }), h('div', { class: 'grow' }, h('strong', null, 'Custom domains are a premium feature'), h('div', { class: 'muted small' }, err.message)), h('a', { class: 'btn primary', href: '/upgrade', 'data-link': '' }, 'Upgrade')) : h('p', { class: 'muted small' }, err.message));
      return;
    }
    const list = data.domains || [];
    if (!list.length) { listBox.replaceChildren(h('p', { class: 'muted small' }, 'No domains connected yet.')); return; }
    listBox.replaceChildren(...list.map((d) => {
      const status = pill(STATUS_LABEL[d.status] || d.status, d.status === 'active' ? 'ok' : d.status === 'suspended' ? 'warn' : '');
      const verifyBtn = h('button', { class: 'btn sm primary', type: 'button', onclick: async () => {
        verifyBtn.disabled = true;
        try { const r = await api(`/api/domains/${d.id}/verify`, { method: 'POST' }); toast(r.message || 'Checked', { icon: r.verified ? 'check' : 'alert' }); await load(); await loadAudit(); }
        catch (err) { toastErr(err); verifyBtn.disabled = false; }
      } }, 'Verify DNS');
      const delBtn = h('button', { class: 'btn sm ghost', type: 'button', onclick: async () => {
        if (!(await confirmDlg(`Remove ${d.domain}? Your venue stays at ${d.fallbackUrl || 'its Vaenue address'}.`, { ok: 'Remove domain' }))) return;
        try { await api(`/api/domains/${d.id}`, { method: 'DELETE' }); toast('Domain removed', { icon: 'check' }); await load(); await loadAudit(); } catch (err) { toastErr(err); }
      } }, 'Remove');
      return h('div', { class: 'card pad col', style: { gap: '.5rem' } },
        h('div', { class: 'row wrap gap-s', style: { alignItems: 'center' } }, h('strong', null, d.domain), status,
          d.sslStatus ? pill('TLS: ' + d.sslStatus) : null, d.entitlementStatus && d.entitlementStatus !== 'active' ? pill('Entitlement: ' + d.entitlementStatus, 'warn') : null),
        d.status !== 'active' ? h('div', { class: 'small' },
          h('div', null, '1. Add this DNS record at your registrar:'),
          h('pre', { class: 'vp-code', style: { margin: '.4rem 0' } }, `Type: TXT\nName: ${d.dns.name}\nValue: ${d.dns.value}`),
          h('div', null, '2. Wait for DNS to propagate, then press Verify DNS.'),
          d.lastError ? h('div', { class: 'muted' }, 'Last check: ' + d.lastError) : null) : null,
        h('div', { class: 'row wrap gap-s small' },
          h('span', null, 'Official:'), h('a', { href: d.officialUrl, target: '_blank', rel: 'noopener' }, d.officialUrl),
          h('span', { class: 'muted' }, '·'), h('span', null, 'Permanent:'), h('a', { href: d.fallbackUrl || '#', target: '_blank', rel: 'noopener' }, d.fallbackUrl || '—')),
        h('div', { class: 'row wrap gap-s' }, verifyBtn, delBtn));
    }));
  }

  /* ---------------- developer dashboard ---------------- */
  const devBox = h('div', { id: 'developer', class: 'col', style: { gap: '.7rem', marginTop: '1rem' } });
  async function loadDev() {
    let keys, hooks, deliveries = { deliveries: [] };
    try { [keys, hooks, deliveries] = await Promise.all([api('/api/developer/keys'), api('/api/developer/webhooks'), api('/api/developer/webhooks/deliveries').catch(() => ({ deliveries: [] }))]); } catch (err) {
      devBox.replaceChildren(h('p', { class: 'muted small' }, err.message || 'Developer tools are not available.'));
      return;
    }
    const keyName = h('input', { class: 'input', placeholder: 'Key name, e.g. Production server', 'aria-label': 'Key name', maxlength: 80 });
    const keyBtn = h('button', { class: 'btn primary', type: 'submit' }, 'Create API key');
    const keyForm = h('form', { class: 'card pad row wrap gap-s', style: { alignItems: 'flex-end' } }, h('label', { class: 'field grow' }, h('span', { class: 'lbl' }, 'New API key'), keyName), keyBtn);
    keyForm.onsubmit = async (e) => {
      e.preventDefault(); keyBtn.disabled = true;
      try {
        const r = await api('/api/developer/keys', { method: 'POST', body: { name: keyName.value.trim() } });
        const secret = h('pre', { class: 'vp-code', style: { margin: '.4rem 0' } }, r.key);
        devBox.prepend(h('div', { class: 'card pad col', style: { gap: '.3rem' } }, h('strong', null, r.notice || 'Copy your key now'), secret));
        keyName.value = '';
        await loadDev();
      } catch (err) { toastErr(err); } finally { keyBtn.disabled = false; }
    };
    const urlIn = h('input', { class: 'input', placeholder: 'https://example.com/webhooks/vaenue', 'aria-label': 'Webhook URL', autocomplete: 'off', spellcheck: 'false' });
    const hookBtn = h('button', { class: 'btn', type: 'submit' }, 'Add webhook');
    const hookForm = h('form', { class: 'card pad row wrap gap-s', style: { alignItems: 'flex-end' } }, h('label', { class: 'field grow' }, h('span', { class: 'lbl' }, 'Webhook endpoint (all events)'), urlIn), hookBtn);
    hookForm.onsubmit = async (e) => {
      e.preventDefault(); hookBtn.disabled = true;
      try {
        const r = await api('/api/developer/webhooks', { method: 'POST', body: { url: urlIn.value.trim(), events: [] } });
        devBox.prepend(h('div', { class: 'card pad col', style: { gap: '.3rem' } }, h('strong', null, 'Signing secret (shown once)'), h('pre', { class: 'vp-code', style: { margin: '.4rem 0' } }, r.secret)));
        urlIn.value = '';
        await loadDev();
      } catch (err) { toastErr(err); } finally { hookBtn.disabled = false; }
    };
    const keyRows = (keys.keys || []).map((k) => h('div', { class: 'row wrap gap-s small', style: { alignItems: 'center' } },
      h('strong', null, k.name), pill(k.prefix), h('span', { class: 'muted' }, k.revokedAt ? 'Revoked' : (k.lastUsedAt ? 'Last used ' + String(k.lastUsedAt).slice(0, 10) : 'Never used')),
      k.revokedAt ? null : h('button', { class: 'btn sm ghost', type: 'button', onclick: async () => { try { await api(`/api/developer/keys/${k.id}`, { method: 'DELETE' }); toast('Key revoked', { icon: 'check' }); await loadDev(); } catch (err) { toastErr(err); } } }, 'Revoke')));
    const hookRows = (hooks.webhooks || []).map((w) => h('div', { class: 'row wrap gap-s small', style: { alignItems: 'center' } },
      h('strong', null, w.url), h('span', { class: 'muted' }, (w.events && w.events.length ? w.events.join(', ') : 'all events')),
      h('button', { class: 'btn sm ghost', type: 'button', onclick: async () => { try { await api(`/api/developer/webhooks/${w.id}`, { method: 'DELETE' }); toast('Webhook removed', { icon: 'check' }); await loadDev(); } catch (err) { toastErr(err); } } }, 'Remove')));
    const deliveryRows = (deliveries.deliveries || []).map((d) => h('div', { class: 'row wrap gap-s small', style: { alignItems: 'center' } },
      pill(d.status === 'delivered' ? 'Delivered' : d.status === 'failed' ? 'Failed' : 'Pending', d.status === 'delivered' ? 'ok' : d.status === 'failed' ? 'warn' : ''),
      h('strong', null, d.event), h('span', { class: 'muted grow ellipsis' }, d.url),
      h('span', { class: 'muted' }, `${d.attempts} attempt${d.attempts === 1 ? '' : 's'}${d.responseStatus ? ' · HTTP ' + d.responseStatus : ''}`),
      d.lastError ? h('span', { class: 'tiny muted' }, d.lastError.slice(0, 80)) : null));
    devBox.replaceChildren(
      h('h2', { style: { margin: '0' } }, 'Developer API'),
      h('p', { class: 'muted small' }, 'API keys and signed webhooks. See ', h('a', { href: '/developers' }, 'the API docs'), '. Keys are shown once; only a hash is stored.'),
      h('div', { class: 'card pad col', style: { gap: '.5rem' } }, h('strong', null, 'API keys'), ...(keyRows.length ? keyRows : [h('p', { class: 'muted small' }, 'No keys yet.')]), keyForm),
      h('div', { class: 'card pad col', style: { gap: '.5rem' } }, h('strong', null, 'Webhooks'), ...(hookRows.length ? hookRows : [h('p', { class: 'muted small' }, 'No webhooks yet.')]), hookForm,
        h('div', { class: 'col', style: { gap: '.4rem', marginTop: '.5rem' } }, h('strong', null, 'Recent deliveries'),
          ...(deliveryRows.length ? deliveryRows : [h('p', { class: 'muted small' }, 'No deliveries yet.')]))));
  }

  const auditBox = h('div', { class: 'col', style: { gap: '.4rem' } });
  async function loadAudit() {
    try {
      const { audit } = await api('/api/domains/audit');
      auditBox.replaceChildren(...(audit.length ? audit.map((a) => h('div', { class: 'row wrap gap-s small' },
        h('strong', null, a.action.replace(/^domain\./, '').replace(/_/g, ' ')),
        h('span', { class: 'muted grow' }, a.detail || ''), h('span', { class: 'tiny muted' }, String(a.at || '').slice(0, 16).replace('T', ' ')))) : [h('p', { class: 'muted small' }, 'No domain activity yet.')]));
    } catch (_) { auditBox.replaceChildren(); }
  }

  wrap.append(
    h('div', { class: 'card pad col', style: { gap: '.7rem' } }, form),
    h('div', { class: 'col', style: { gap: '.6rem' } }, h('h2', { style: { margin: 0 } }, 'Your domains'), listBox,
      h('div', { class: 'card pad col', style: { gap: '.4rem' } }, h('strong', null, 'Domain activity'), auditBox)),
    devBox);
  await load();
  await loadAudit();
  await loadDev();
}

export const barPinned = null;
export function unmount() { if (document.body.dataset.page === 'home') delete document.body.dataset.page; }
