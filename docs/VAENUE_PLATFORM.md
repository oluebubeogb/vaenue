# Vaenue platform transformation — what is built

This release implements as much of the *Vaenue Platform Transformation Blueprint v1.0* as fits the
existing modular monolith, without rewriting the working 1venue-derived product.

## Phase status

| Phase | Status | What is done | What is partial or pending |
|---|---|---|---|
| 0 — Repository audit | Done | Existing architecture read (docs/BLUEPRINT.md, README, routes, migrations, auth, wallet, LiveKit, tests). Baseline tests run with Bun. | No separate audit document beyond this file and the existing docs. |
| 1 — Vaenue foundation | Most done | New product-led homepage; brand + logo; permanent unique venue slugs with DB unique index and numeric suffix on collision; reserved system routes; slug tombstones on delete; `/join/:code` links and route only (no old `/<code>`, `/r/`, `/j/` or `/ABC-234` room links); venue pages only at `/<slug>` (no `/v/:slug`); products table (org/com); runtime feature management with global/product/plan/account/venue/user overrides, dependencies, env kill-switches, audit log, and server-side enforcement on HTTP APIs and LiveKit media grants; admin UI at `/admin/features`. | Custom-domain and tenant scoping uses the owner account as tenant (no separate tenants table); feature switches apply to new tokens/permissions, not to cut active meetings; some room-level WebSocket plugins still read only global runtime flags. |
| 2 — Audio-first freemium | Partial | Instant meeting asks Audio room (default) or Audio + video; camera off by default and server denies camera for audio-only rooms; usage_records + usage_ledger with idempotency keys; monthly allowances per plan; audio participant-minute sampler every minute; video/screen minutes from room participants with membership + allowance checks; `/usage` page with upgrade prompt; editable allowances via admin API. | Recording/transcription/AI/storage usage kinds exist in the ledger but are not yet automatically recorded by those existing features; video allowances are enforced when reported in rooms, not at the LiveKit layer; no in-room upgrade prompt yet. |
| 3 — Vaenue.com commercial channel | Partial | `vaenue.com` host serves a commercial pricing/billing page (`public/commercial.html`) and redirects other paths to vaenue.org; existing Paystack checkout, verified webhooks, subscriptions, grace period, receipts and billing history are reused; `/pricing` route points at the plan page; home and docs link to upgrade/billing. | No separate cross-domain single-use login exchange for vaenue.com; .com only renders the commercial page; invoices are the existing printable receipts. |
| 4 — Custom domains | Partial | `custom_domains` + `domain_mappings` tables; dashboard at `/domains`; DNS TXT ownership challenge (`_vaenue-challenge.<domain>`); verification states (pending, awaiting verification, verified, active, suspended, dns misconfigured, removed, cert error); host-header validation against the request Host (never arbitrary params); active alias resolves to the same venue ID and content; custom-domain `/join/:code` opens the same session; entitlement checked live, mapping suspends when the plan lapses and restores on renewal; permanent vaenue.org URL always works; fallback is never auto-redirected to the custom domain. | TLS provisioning is external (proxy/CDN); ssl_status is reported but no ACME client is included; DNS is not rechecked on a timer; custom-domain session paths beyond `/join/:code` stay in the app shell; no audit UI beyond audit_logs. |
| 5 — Developer platform | Partial | Hashed API keys (`vn_<prefix>_<secret>`) shown once with scopes and revocation; bearer authentication and per-key rate limit on `/api/v1/*`; endpoints for venues, sessions, session detail, attendance and usage; signed webhooks (`X-Vaenue-Signature`, timestamp) with retries up to 5 attempts and delivery log; dashboard section at `/domains#developer`; API docs at `/developers`. | No SDKs; no embedded audio widget yet (sessions return a join link); webhook delivery log has no UI; API keys are not plan-gated by default (switchable with `developerApi`). |
| 6 — Commercial expansion | Pending | — | More tiers, advanced branding, multiple venue admins upgrades, theme marketplace, enterprise controls and extra integrations are not started. |

## New configuration

| Variable | Default | Purpose |
|---|---|---|
| `COMMERCIAL_HOST` | `vaenue.com` | Host that serves the commercial page. |
| `API_KEY_RATE_PER_MIN` | `120` | Requests per minute per developer API key. |
| `FEATURE_<FEATURE_KEY>` | — | Emergency kill-switch, e.g. `FEATURE_CUSTOM_DOMAINS=false`. Normal control is the admin UI/API. |

## Key files

- `src/features/vaenue/` — `catalog.js`, `features.js` (runtime switches), `gate.js` (HTTP enforcement), `slugs.js`, `venue-page.js`, `usage.js`, `domains.js`, `developer.js`, `routes.js`, `http.js` (host routing).
- `src/features/vaenue/migrations/20261228090000_vaenue_platform.sql` and `migrations/sqlite/046_vaenue_platform.sql` — twin migrations.
- `public/js/pages/home.js` — new homepage; `public/commercial.html`, `public/developers.html` — static pages.
- `public/js/pages/domains.js`, `usage.js`, `admin-features.js` — new workspace pages.
- `src/lib/features.js` + `src/lib/runtime-flags.js` — synchronous runtime flag bridge for room plugins.
- `test/vaenue-platform.test.js` — unit tests for the new logic.

## What was not verified live

- No database driver is available in this environment (`better-sqlite3` needs a native build, no PostgreSQL), so the new migrations, routes and pages were not exercised against a running server. Unit tests, CSS build and ESM checks pass.
