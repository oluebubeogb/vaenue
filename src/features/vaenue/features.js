/**
 * Runtime feature management. Resolves the effective state of a feature from:
 *   catalogue default -> feature row config -> global -> product -> plan -> account -> venue -> user
 * The most specific layer that sets `enabled` wins. Environment variables are emergency
 * kill-switches and always win. Writes are audited and refresh the synchronous snapshot used
 * by WebSocket plugins (src/lib/runtime-flags.js).
 */
const { one, many, q } = require('../../core/db');
const { CATALOG, SCOPES, SCOPE_ORDER, BY_KEY, envName, envDisabled, parseJson } = require('./catalog');
const { setRuntimeFlags } = require('../../lib/runtime-flags');

const TTL = 15000;
let cache = null;
let cacheAt = 0;

async function ensureCatalog() {
  for (const f of CATALOG) {
    await q(
      `INSERT INTO features (key, name, description, category, default_enabled) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (key) DO UPDATE SET name=EXCLUDED.name, description=EXCLUDED.description, category=EXCLUDED.category`,
      [f.key, f.name, f.description, f.category, f.default !== false]
    );
  }
}

async function loadOverrides(fresh) {
  if (!fresh && cache && Date.now() - cacheAt < TTL) return cache;
  await ensureCatalog();
  let rows = [];
  try { rows = await many('SELECT * FROM feature_overrides'); } catch (_) { rows = []; }
  let featureRows = [];
  try { featureRows = await many('SELECT * FROM features'); } catch (_) { featureRows = []; }
  const overrides = new Map();
  for (const r of rows) overrides.set(`${r.feature_key}|${r.scope}|${r.scope_id || ''}|${r.product || ''}`, r);
  const featureMap = new Map(featureRows.map((r) => [r.key, r]));
  cache = { overrides, featureRows: featureMap };
  cacheAt = Date.now();
  return cache;
}

function clearCache() { cache = null; cacheAt = 0; }

/** Merge config layers (later wins). */
function mergeConfig(base, patch) {
  const a = parseJson(base, {});
  const b = parseJson(patch, {});
  if (!b || typeof b !== 'object') return a;
  if (!a || typeof a !== 'object') return b;
  return { ...a, ...b };
}

/** Pure effective-state calculation from loaded data. Exported for tests. */
function resolvePure(key, ctx = {}, data) {
  const entry = BY_KEY.get(key);
  if (!entry) return { key, enabled: false, source: 'unknown', config: {}, layers: [] };
  const layers = [];
  let enabled = entry.default !== false;
  let source = 'catalog';
  let config = {};
  const featureRow = data && data.featureRows && data.featureRows.get(key);
  if (featureRow) {
    if (featureRow.default_enabled != null) { enabled = !!Number(featureRow.default_enabled); }
    config = mergeConfig(config, featureRow.config);
  }
  if (envDisabled(key)) {
    return { key, enabled: false, source: 'env:' + envName(key), config, layers: [{ scope: 'env', scopeId: '', enabled: false }] };
  }
  const pick = (scope, scopeId, product = '') => data && data.overrides && data.overrides.get(`${key}|${scope}|${scopeId == null ? '' : scopeId}|${product || ''}`);
  const steps = [
    ['global', '', ''],
    ['product', ctx.product || '', ctx.product || ''],
    ['plan', ctx.plan || '', ''],
    ['account', ctx.accountId == null ? '' : String(ctx.accountId), ''],
    ['venue', ctx.venueId == null ? '' : String(ctx.venueId), ''],
    ['user', ctx.userId == null ? '' : String(ctx.userId), ''],
  ];
  for (const [scope, scopeId, product] of steps) {
    if ((scope === 'product' || scope === 'plan' || scope === 'account' || scope === 'venue' || scope === 'user') && !scopeId) continue;
    const row = pick(scope, scopeId, product);
    if (!row) continue;
    const layerEnabled = row.enabled == null ? null : !!Number(row.enabled);
    if (layerEnabled != null) {
      enabled = layerEnabled;
      source = scope + (scopeId ? ':' + scopeId : '');
    }
    if (row.config != null) config = mergeConfig(config, row.config);
    layers.push({ scope, scopeId, enabled: layerEnabled });
  }
  // Dependencies
  if (enabled && Array.isArray(entry.dependsOn)) {
    for (const dep of entry.dependsOn) {
      const d = resolvePure(dep, ctx, data);
      if (!d.enabled) { enabled = false; source = 'dependency:' + dep; break; }
    }
  }
  return { key, name: entry.name, description: entry.description, category: entry.category, enabled, source, config, layers };
}

/** Effective state for one feature. ctx: { product, plan, accountId, venueId, userId }. */
async function effective(key, ctx = {}) {
  const data = await loadOverrides();
  return resolvePure(key, ctx, data);
}

/** Effective state for every catalogue feature (for UI and admin). */
async function listEffective(ctx = {}) {
  const data = await loadOverrides();
  const out = {};
  for (const f of CATALOG) out[f.key] = resolvePure(f.key, ctx, data);
  return out;
}

/** Enable/disable one feature for the current context. Returns the effective state. */
async function isEnabled(key, ctx = {}) {
  const e = await effective(key, ctx);
  return e.enabled;
}

/**
 * Enforce a feature on the server. ctx needs enough scope to resolve the plan
 * (userId or plan). Throws 403 with `upgrade` when the plan is the blocker.
 */
async function requireFeature(key, ctx = {}) {
  const c = { ...ctx };
  if (!c.plan && c.userId) {
    try { c.plan = (await require('../../lib/plans').entitlements(c.userId)).plan; } catch (_) { c.plan = 'free'; }
  }
  const e = await effective(key, c);
  if (e.enabled) return e;
  const entry = BY_KEY.get(key);
  const upgrade = !!(entry && entry.planDefaults && c.plan && entry.planDefaults[c.plan] === false);
  const err = new Error(entry ? `${entry.name} is not available${upgrade ? ' on your plan' : ' right now'}.` : 'Feature disabled');
  err.status = 403; err.expose = true;
  if (upgrade) err.upgrade = true;
  throw err;
}

async function audit(actorId, action, targetType, targetId, detail) {
  try {
    await q('INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, detail) VALUES ($1,$2,$3,$4,$5)',
      [actorId || null, action, targetType || null, targetId == null ? null : String(targetId), detail == null ? null : (typeof detail === 'string' ? detail : JSON.stringify(detail))]);
  } catch (e) { console.warn('[audit]', e.message); }
}

/** Set or clear an override, e.g. setOverride('recording', { scope:'plan', scopeId:'free', enabled:false }, adminId). */
async function setOverride(key, patch, actorId) {
  if (!BY_KEY.has(key)) { const e = new Error('Unknown feature'); e.status = 400; throw e; }
  const scope = String(patch.scope || '');
  if (!SCOPES.includes(scope)) { const e = new Error('Unknown scope'); e.status = 400; throw e; }
  const scopeId = scope === 'global' ? '' : String(patch.scopeId == null ? '' : patch.scopeId).trim();
  if (scope !== 'global' && !scopeId) { const e = new Error('scopeId is required for this scope'); e.status = 400; throw e; }
  if (scope === 'plan' && !['free', 'pro', 'business', 'organisation'].includes(scopeId)) {
    const e = new Error('Plan scope must be free, pro, business or organisation'); e.status = 400; throw e;
  }
  const product = scope === 'product' ? (String(patch.product || scopeId) === 'com' ? 'com' : String(patch.product || scopeId) === 'org' ? 'org' : '') : '';
  if (scope === 'product' && !product) { const e = new Error('Product must be org or com'); e.status = 400; throw e; }
  const enabled = patch.enabled === undefined || patch.enabled === null ? null : (patch.enabled ? 1 : 0);
  const config = patch.config === undefined || patch.config === null ? null : JSON.stringify(patch.config);
  await ensureCatalog();
  if (enabled == null && config == null) {
    await q('DELETE FROM feature_overrides WHERE feature_key=$1 AND scope=$2 AND scope_id=$3 AND product=$4', [key, scope, scopeId, product]);
    await audit(actorId, 'feature.reset', 'feature', key, { scope, scopeId, product });
  } else {
    await q(
      `INSERT INTO feature_overrides (feature_key, scope, scope_id, product, enabled, config, updated_by, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
       ON CONFLICT (feature_key, scope, scope_id, product) DO UPDATE SET enabled=EXCLUDED.enabled, config=EXCLUDED.config, updated_by=EXCLUDED.updated_by, updated_at=NOW()`,
      [key, scope, scopeId, product, enabled, config, actorId || null]
    );
    await audit(actorId, 'feature.update', 'feature', key, { scope, scopeId, product, enabled: enabled == null ? null : !!enabled, config: patch.config || null });
  }
  clearCache();
  await refreshRuntimeFlags();
  return effective(key, { product: product || undefined });
}

async function listOverrides(key) {
  const data = await loadOverrides(true);
  return [...data.overrides.values()].filter((r) => !key || r.feature_key === key).map((r) => ({
    id: r.id, featureKey: r.feature_key, scope: r.scope, scopeId: r.scope_id || '', product: r.product || '',
    enabled: r.enabled == null ? null : !!Number(r.enabled), config: parseJson(r.config, null), updatedBy: r.updated_by, updatedAt: r.updated_at,
  }));
}

async function recentAudit(limit = 100) {
  const rows = await many('SELECT * FROM audit_logs ORDER BY id DESC LIMIT $1', [limit]).catch(() => []);
  return rows.map((r) => ({ id: r.id, actorId: r.actor_user_id, action: r.action, targetType: r.target_type, targetId: r.target_id, detail: parseJson(r.detail, r.detail), at: r.created_at }));
}

/** Push the global runtime state into synchronous flags used by room plugins. */
async function refreshRuntimeFlags() {
  try {
    const data = await loadOverrides();
    const map = {};
    for (const f of CATALOG) map[f.key] = resolvePure(f.key, {}, data).enabled;
    setRuntimeFlags(map);
  } catch (e) { console.warn('[features] runtime flags', e.message); }
}

module.exports = {
  CATALOG, SCOPES, SCOPE_ORDER, ensureCatalog, effective, listEffective, isEnabled, requireFeature,
  setOverride, listOverrides, recentAudit, clearCache, refreshRuntimeFlags, resolvePure, audit,
};
