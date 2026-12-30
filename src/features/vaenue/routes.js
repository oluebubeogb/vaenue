/**
 * Vaenue platform API routes.
 *   GET  /api/features                         effective runtime switches for the caller
 *   GET  /api/usage                            my usage this month and plan allowances
 *   POST /api/rooms/:code/usage                room participant reports camera/screen state (metered)
 *   GET/POST /api/domains                      custom domains (premium alias of a venue)
 *   POST /api/domains/:id/verify  DELETE /api/domains/:id
 *   GET/POST /api/developer/keys   DELETE /api/developer/keys/:id
 *   GET/POST /api/developer/webhooks   DELETE /api/developer/webhooks/:id
 *   GET/POST /api/v1/venues, GET/POST /api/v1/sessions, GET /api/v1/sessions/:code,
 *   GET /api/v1/sessions/:code/attendance, GET /api/v1/usage            (API key auth)
 * Admin:
 *   GET  /api/admin/features                   catalogue, effective global state, overrides, audit
 *   PUT  /api/admin/features/:key              { scope, scopeId?, product?, enabled?, config? }
 *   POST /api/admin/features/reset             { key, scope, scopeId?, product? }
 *   GET  /api/admin/audit
 *   GET/PUT /api/admin/usage/allowances
 *   GET  /api/topbar                           dynamic top bar config (public)
 *   GET/PUT /api/admin/topbar, POST /api/admin/topbar/reset
 */
module.exports = function routes(route, kit) {
  const { requireUser, getAuthUser, httpError, int, roomParticipant, normCode } = kit;
  const features = require('./features');
  const usage = require('./usage');
  const domains = require('./domains');
  const developer = require('./developer');
  const topbar = require('./topbar');

  async function admin(ctx) {
    const u = await requireUser(ctx.req, ctx.res);
    if (!u.isAdmin) throw httpError(403, 'Admins only.');
    return u;
  }

  async function myContext(req, res) {
    const u = await getAuthUser(req, res);
    if (!u) return { product: 'org' };
    let plan = 'free';
    let venueId = null;
    try { plan = (await require('../../lib/plans').entitlements(u.id)).plan; } catch (_) {}
    try {
      if (u.id) {
        const v = await require('../../core/db').one('SELECT id FROM venues WHERE owner_user_id=$1 ORDER BY id ASC LIMIT 1', [u.id]);
        if (v) venueId = v.id;
      }
    } catch (_) {}
    return { product: 'org', plan, userId: u.id, accountId: u.id, venueId };
  }

  /* ------------------------------------------------------------ features */
  route('GET', '/api/features', async (ctx) => {
    const c = await myContext(ctx.req, ctx.res);
    return { features: await features.listEffective(c), product: c.product };
  });

  /* ------------------------------------------------------------ usage */
  route('GET', '/api/usage', async (ctx) => {
    const u = await requireUser(ctx.req, ctx.res);
    return usage.summary(u.id);
  });

  // In-room device state report. The participant must prove room membership with the room credential.
  route('POST', '/api/rooms/([A-Za-z0-9-]+)/usage', async (ctx, [code]) => {
    const rp = roomParticipant(ctx.req, code);
    if (!rp) throw httpError(401, 'Join the room to report device use');
    const b = await ctx.body().catch(() => ({})) || {};
    const video = !!b.video;
    const screen = !!b.screen;
    const p = rp.participant;
    p.mediaState = { video, screen };
    const userId = p.userId || rp.meeting.hostUserId || null;
    const bucket = Math.floor(Date.now() / 60000);
    if (userId) {
      if (video) {
        const ok = await features.isEnabled('videoMeetings', { userId, venueId: null });
        if (!ok) throw Object.assign(httpError(403, 'Video meetings are not available right now.'), { expose: true });
        if (!(await usage.hasAllowance(userId, 'video_participant_minutes', 1))) {
          const e = httpError(403, 'Your video allowance for this month is used up. Upgrade for more video minutes.');
          e.upgrade = true; e.expose = true; throw e;
        }
      }
      const report = async (kind, on, prefix) => {
        if (!on) return;
        await usage.recordUsage({ idempotencyKey: `${prefix}:${rp.code}:${p.id}:${bucket}`, userId, sessionCode: rp.code, kind, quantity: 1, source: 'participant-report' }).catch(() => null);
      };
      await report('video_participant_minutes', video, 'video');
      await report('screen_share_minutes', screen, 'screen');
    }
    return { ok: true, video, screen, allowance: userId ? await usage.summary(userId) : null };
  });

  /* ------------------------------------------------------------ custom domains */
  route('GET', '/api/domains', async (ctx) => {
    const u = await requireUser(ctx.req, ctx.res);
    return { domains: await domains.listDomains(u.id) };
  });
  route('GET', '/api/domains/audit', async (ctx) => {
    const u = await requireUser(ctx.req, ctx.res);
    return { audit: await domains.recentAudit(u.id) };
  });
  route('POST', '/api/domains', async (ctx) => {
    const u = await requireUser(ctx.req, ctx.res);
    const b = await ctx.body();
    const out = await domains.addDomain(u.id, { domain: b.domain, venueId: b.venueId != null ? int(b.venueId) : null, path: b.path });
    return { $status: 201, $body: out };
  });
  route('POST', '/api/domains/(\\d+)/verify', async (ctx, [id]) => {
    const u = await requireUser(ctx.req, ctx.res);
    return domains.verifyDomain(u.id, int(id));
  });
  route('DELETE', '/api/domains/(\\d+)', async (ctx, [id]) => {
    const u = await requireUser(ctx.req, ctx.res);
    return domains.removeDomain(u.id, int(id));
  });

  /* ------------------------------------------------------------ developer dashboard */
  route('GET', '/api/developer/keys', async (ctx) => {
    const u = await requireUser(ctx.req, ctx.res);
    await features.requireFeature('developerApi', { userId: u.id });
    return { keys: await developer.listKeys(u.id), scopes: developer.SCOPES };
  });
  route('POST', '/api/developer/keys', async (ctx) => {
    const u = await requireUser(ctx.req, ctx.res);
    await features.requireFeature('developerApi', { userId: u.id });
    const b = await ctx.body();
    return { $status: 201, $body: await developer.createKey(u.id, { name: b.name, scopes: b.scopes }) };
  });
  route('DELETE', '/api/developer/keys/(\\d+)', async (ctx, [id]) => {
    const u = await requireUser(ctx.req, ctx.res);
    await features.requireFeature('developerApi', { userId: u.id });
    return developer.revokeKey(u.id, int(id));
  });
  route('GET', '/api/developer/webhooks', async (ctx) => {
    const u = await requireUser(ctx.req, ctx.res);
    await features.requireFeature('webhooks', { userId: u.id });
    return { webhooks: await developer.listWebhooks(u.id), events: developer.API_EVENTS };
  });
  route('GET', '/api/developer/webhooks/deliveries', async (ctx) => {
    const u = await requireUser(ctx.req, ctx.res);
    await features.requireFeature('webhooks', { userId: u.id });
    return { deliveries: await developer.listDeliveries(u.id) };
  });
  route('POST', '/api/developer/webhooks', async (ctx) => {
    const u = await requireUser(ctx.req, ctx.res);
    await features.requireFeature('webhooks', { userId: u.id });
    const b = await ctx.body();
    return { $status: 201, $body: await developer.createWebhook(u.id, { url: b.url, events: b.events }) };
  });
  route('DELETE', '/api/developer/webhooks/(\\d+)', async (ctx, [id]) => {
    const u = await requireUser(ctx.req, ctx.res);
    await features.requireFeature('webhooks', { userId: u.id });
    return developer.removeWebhook(u.id, int(id));
  });

  /* ------------------------------------------------------------ /api/v1 (API key) */
  function keyOf(ctx) {
    const k = ctx.req.apiKey;
    if (!k) throw httpError(401, 'Send an API key: Authorization: Bearer vn_…');
    return k;
  }
  route('GET', '/api/v1/venues', async (ctx) => {
    const k = keyOf(ctx); developer.requireScope(k, 'venues:read');
    return { venues: await developer.listApiVenues(k.userId) };
  });
  route('POST', '/api/v1/venues', async (ctx) => {
    const k = keyOf(ctx); developer.requireScope(k, 'venues:write');
    const b = await ctx.body();
    return { $status: 201, $body: await developer.createApiVenue(k.userId, b) };
  });
  route('GET', '/api/v1/sessions', async (ctx) => {
    const k = keyOf(ctx); developer.requireScope(k, 'sessions:read');
    const rows = await require('../../core/db').many('SELECT code, name, status, created_at FROM scheduled_meetings WHERE host_user_id=$1 ORDER BY id DESC LIMIT 50', [k.userId]);
    return { sessions: rows.map((r) => ({ code: r.code, name: r.name, status: r.status, createdAt: r.created_at })) };
  });
  route('POST', '/api/v1/sessions', async (ctx) => {
    const k = keyOf(ctx); developer.requireScope(k, 'sessions:write');
    const b = await ctx.body();
    return { $status: 201, $body: await developer.createApiSession(k.userId, b) };
  });
  route('GET', '/api/v1/sessions/([A-Za-z0-9-]{3,16})', async (ctx, [code]) => {
    const k = keyOf(ctx); developer.requireScope(k, 'sessions:read');
    return developer.getApiSession(k.userId, code);
  });
  route('GET', '/api/v1/sessions/([A-Za-z0-9-]{3,16})/attendance', async (ctx, [code]) => {
    const k = keyOf(ctx); developer.requireScope(k, 'attendance:read');
    return developer.getAttendance(k.userId, normCode(code));
  });
  route('GET', '/api/v1/usage', async (ctx) => {
    const k = keyOf(ctx); developer.requireScope(k, 'usage:read');
    return usage.summary(k.userId);
  });

  /* ------------------------------------------------------------ admin */
  route('GET', '/api/admin/features', async (ctx) => {
    await admin(ctx);
    const [catalog, overrides, audit] = await Promise.all([
      features.listEffective({ product: 'org' }),
      features.listOverrides(),
      features.recentAudit(100),
    ]);
    return {
      catalog: features.CATALOG.map((f) => ({ key: f.key, name: f.name, description: f.description, category: f.category, default: f.default !== false, planDefaults: f.planDefaults || null, effective: catalog[f.key] })),
      scopes: features.SCOPES,
      overrides,
      audit,
    };
  });
  route('PUT', '/api/admin/features/([A-Za-z0-9_]+)', async (ctx, [key]) => {
    const u = await admin(ctx);
    const b = await ctx.body();
    return { feature: await features.setOverride(key, { scope: b.scope, scopeId: b.scopeId, product: b.product, enabled: b.enabled, config: b.config }, u.id) };
  });
  route('POST', '/api/admin/features/reset', async (ctx) => {
    const u = await admin(ctx);
    const b = await ctx.body();
    return { feature: await features.setOverride(b.key, { scope: b.scope, scopeId: b.scopeId, product: b.product, enabled: null, config: null }, u.id) };
  });
  route('GET', '/api/admin/audit', async (ctx) => {
    await admin(ctx);
    return { audit: await features.recentAudit(200) };
  });
  route('GET', '/api/admin/usage/allowances', async (ctx) => {
    await admin(ctx);
    return { allowances: await usage.getAllowances({ fresh: true }), defaults: usage.DEFAULT_ALLOWANCES, kinds: usage.KINDS };
  });
  route('PUT', '/api/admin/usage/allowances', async (ctx) => {
    const u = await admin(ctx);
    const b = await ctx.body();
    return { allowances: await usage.setAllowances(b.allowances || b, u.id) };
  });

  /* ------------------------------------------------------------ top bar */
  route('GET', '/api/topbar', async (ctx) => {
    ctx.res.setHeader('Cache-Control', 'no-store');
    return topbar.getConfig();
  });
  route('GET', '/api/admin/topbar', async (ctx) => {
    await admin(ctx);
    ctx.res.setHeader('Cache-Control', 'no-store');
    return topbar.getConfig({ fresh: true });
  });
  route('PUT', '/api/admin/topbar', async (ctx) => {
    const u = await admin(ctx);
    const b = await ctx.body();
    return topbar.saveConfig(b, u.id);
  });
  route('POST', '/api/admin/topbar/reset', async (ctx) => {
    const u = await admin(ctx);
    return topbar.resetConfig(u.id);
  });
};
