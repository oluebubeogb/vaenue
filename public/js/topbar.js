// Dynamic top bar: breadcrumb trail + one per-page differentiator (greeting, quick links,
// search or join box). The config comes from GET /api/topbar and is editable at /admin/topbar;
// when nothing matches a page, a simple "Home / <page title>" breadcrumb is shown.
import { h } from './ui.js';
import { icon } from './icons.js';

let cfg = null;
let loading = null;

export async function loadTopbar(force = false) {
  if (cfg && !force) return cfg;
  if (!loading || force) {
    loading = fetch('/api/topbar')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d && Array.isArray(d.pages)) cfg = d; return cfg; })
      .catch(() => cfg)
      .finally(() => { loading = null; });
  }
  return loading;
}

export function topbarConfig() { return cfg; }

export function findPage(path) {
  const pages = (cfg && cfg.pages) || [];
  for (const p of pages) {
    try { if (new RegExp(p.match).test(path)) return p; } catch { /* bad pattern: skip */ }
  }
  return null;
}

const crumbLink = (label, href) => h('a', { class: 'crumb-link', href, 'data-link': '' }, label);
// Pages that need an account: hide these quick links while the visitor is logged out.
const LOGGED_OUT_HIDDEN = /^\/(create|dashboard)(?:[/?#]|$)/;

function authBit(ctx) {
  const next = location.pathname + location.search;
  const user = ctx.state && ctx.state.user;
  if (user) {
    const name = String(user.displayName || user.username || '').split(' ')[0];
    return h('span', { class: 'crumb-auth' },
      h('span', { class: 'crumb-auth-hi' }, 'Hi,'),
      h('strong', null, name || 'there'));
  }
  return h('span', { class: 'crumb-auth' },
    h('span', { class: 'crumb-auth-hi' }, 'Hi,'),
    h('a', { class: 'crumb-auth-link', href: ctx.loginUrl(next), 'data-link': '' }, 'Log in'),
    h('span', { class: 'crumb-auth-or' }, 'or'),
    h('a', { class: 'crumb-auth-link', href: ctx.signupUrl(next), 'data-link': '' }, 'Sign up'));
}

function searchBit(ctx) {
  const input = h('input', { class: 'crumb-input', type: 'search', placeholder: 'Search events, people, scripture…', 'aria-label': 'Search' });
  const form = h('form', { class: 'crumb-form', role: 'search' }, h('span', { class: 'crumb-ic', html: icon('search', { size: 15 }) }), input);
  form.onsubmit = (e) => { e.preventDefault(); const q = input.value.trim(); if (q) ctx.navigate('/search?q=' + encodeURIComponent(q)); else input.focus(); };
  return form;
}

function joinBit(ctx) {
  const input = h('input', { class: 'crumb-input', placeholder: 'Join code', maxlength: 12, 'aria-label': 'Join code', autocapitalize: 'none', autocomplete: 'off', spellcheck: 'false' });
  const go = () => {
    const c = ctx.parseCode ? ctx.parseCode(input.value) : String(input.value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (c && c.length >= 6) ctx.navigate('/join/' + c); else input.focus();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  const form = h('form', { class: 'crumb-form' }, h('span', { class: 'crumb-ic', html: icon('hash', { size: 15 }) }), input,
    h('button', { class: 'btn sm primary', type: 'submit' }, 'Join'));
  form.onsubmit = (e) => { e.preventDefault(); go(); };
  return form;
}

function linksBit(links, cls = 'crumb-links') {
  if (!links || !links.length) return null;
  return h('span', { class: cls }, ...links.map((l) => h('a', { class: 'crumb-act', href: l.href, 'data-link': '' }, l.label)));
}

export function renderTopbar(el, path, ctx) {
  if (!el) return;
  path = path || '/';
  const page = findPage(path);
  const trail = page ? (page.trail || []) : (path === '/' ? [] : [{ label: 'Home', href: '/' }]);
  const label = page ? page.label : (ctx.titleForPath ? ctx.titleForPath(path) : '');

  const parts = [];
  const showCrumb = !!label && (path !== '/' || trail.length > 0);
  if (showCrumb) {
    const crumb = h('nav', { class: 'crumb-nav', 'aria-label': 'Breadcrumb' });
    trail.forEach((t, i) => {
      if (i) crumb.append(h('span', { class: 'crumb-sep', 'aria-hidden': 'true', html: icon('chevronRight', { size: 13 }) }));
      crumb.append(crumbLink(t.label, t.href));
    });
    if (trail.length) crumb.append(h('span', { class: 'crumb-sep', 'aria-hidden': 'true', html: icon('chevronRight', { size: 13 }) }));
    crumb.append(h('span', { class: 'crumb-here', 'aria-current': 'page' }, label));
    parts.push(crumb);
  }

  const mode = page ? page.mode : 'auto';
  const effective = mode === 'auto' ? (path === '/' ? 'auth' : 'links') : mode;
  const guest = !(ctx.state && ctx.state.user);
  const pageLinks = ((page && page.links) || []).filter((l) => !guest || !LOGGED_OUT_HIDDEN.test(l.href));
  const diff = [];
  if (page && page.lead) diff.push(h('span', { class: 'crumb-lead' }, page.lead));
  if (effective === 'auth') {
    diff.push(authBit(ctx));
    const links = linksBit(pageLinks);
    if (links) diff.push(links);
  } else if (effective === 'links') {
    const links = linksBit(pageLinks);
    if (links) diff.push(links);
  } else if (effective === 'search') {
    diff.push(searchBit(ctx));
  } else if (effective === 'join') {
    diff.push(joinBit(ctx));
  }
  if (diff.length) {
    if (parts.length) parts.push(h('span', { class: 'crumb-div', 'aria-hidden': 'true' }));
    parts.push(h('div', { class: 'crumb-diff' }, ...diff));
  }
  el.replaceChildren(...parts);
}
