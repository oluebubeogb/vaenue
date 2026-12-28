/**
 * Server-side feature gate for existing HTTP APIs. Hiding a button is not security:
 * every mapped endpoint checks the effective runtime switch (with plan/venue/user scope).
 */
const { getAuthUser } = require('../../lib/auth');
const config = require('../../config');
const { sendJSON } = require('../../lib/http');

const MAPPINGS = [
  [/^\/api\/ai\//, 'aiSummaries'],
  [/^\/api\/stt(\/|$)/, 'transcription'],
  [/^\/api\/files(\/|$)/, 'fileUploads', ['POST', 'PUT']],
  [/^\/api\/domains(\/|$)/, 'customDomains'],
  [/^\/api\/developer\/webhooks(\/|$)/, 'webhooks'],
  [/^\/api\/developer\//, 'developerApi'],
  [/^\/api\/v1\//, 'developerApi'],
];

function featureFor(method, path) {
  for (const [re, key, methods] of MAPPINGS) {
    if (!re.test(path)) continue;
    if (methods && !methods.includes(method)) continue;
    return key;
  }
  return null;
}

/** Returns true when the gate already answered the request. */
async function enforce(req, res, parsed) {
  const key = featureFor(req.method, parsed.pathname);
  if (!key) return false;
  const features = require('./features');
  try {
    let userId = req.apiKey && req.apiKey.userId;
    if (!userId) {
      const u = await getAuthUser(req, res).catch(() => null);
      userId = u && u.id;
    }
    const ctx = { userId: userId || null };
    if (userId) {
      try { ctx.plan = (await require('../../lib/plans').entitlements(userId)).plan; } catch (_) { ctx.plan = 'free'; }
    }
    await features.requireFeature(key, ctx);
    return false;
  } catch (e) {
    sendJSON(res, e.status || 403, { error: e.message || 'Feature disabled', ...(e.upgrade ? { upgrade: true } : {}) });
    return true;
  }
}

module.exports = { MAPPINGS, featureFor, enforce };
