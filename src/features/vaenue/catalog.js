/**
 * Feature catalogue for the Vaenue admin runtime switches. Each key can be overridden at
 * global, product (org/com), plan, account, venue and user scope. Every switch has a safe
 * default that preserves the existing working product.
 */
const CATALOG = [
  { key: 'videoMeetings', name: 'Video meetings', description: 'Camera and video in sessions. Camera stays off by default.', category: 'Media', default: true },
  { key: 'audioMeetings', name: 'Audio meetings', description: 'Voice rooms and audio-first instant sessions.', category: 'Media', default: true },
  { key: 'screenShare', name: 'Screen sharing', description: 'Screen share and presentation mode in rooms.', category: 'Media', default: true },
  { key: 'recording', name: 'Recording', description: 'Browser-side recordings and cloud replay storage.', category: 'Media', default: true },
  { key: 'chat', name: 'Chat', description: 'Room chat, direct messages and group chats.', category: 'Engagement', default: true },
  { key: 'polls', name: 'Polls', description: 'Live polls and votes in sessions.', category: 'Engagement', default: true },
  { key: 'qa', name: 'Q&A', description: 'Questions, upvotes and AI answers.', category: 'Engagement', default: true },
  { key: 'waitingRoom', name: 'Waiting room', description: 'Host admits guests before they enter a session.', category: 'Meetings', default: true },
  { key: 'breakouts', name: 'Breakout rooms', description: 'Split a session into smaller rooms.', category: 'Meetings', default: true },
  { key: 'captions', name: 'Captions', description: 'Live captions in rooms.', category: 'AI', default: true },
  { key: 'transcription', name: 'Transcription', description: 'Saved transcripts and captions export.', category: 'AI', default: true },
  { key: 'aiSummaries', name: 'AI summaries and helpers', description: 'Summaries, catch-up, translation and other AI tools.', category: 'AI', default: true },
  { key: 'fileUploads', name: 'File uploads', description: 'Shared files, materials and chat attachments.', category: 'Content', default: true },
  { key: 'customDomains', name: 'Custom domains', description: 'Connect a customer-owned domain as an alias of a venue.', category: 'Premium', default: true, planDefaults: { free: false, pro: true, business: true, organisation: true } },
  { key: 'customBranding', name: 'Custom branding', description: 'Venue logo, cover, colours and about text.', category: 'Premium', default: true },
  { key: 'developerApi', name: 'Developer API', description: 'API keys and /api/v1 endpoints.', category: 'Developers', default: true },
  { key: 'webhooks', name: 'Webhooks', description: 'Signed event deliveries to customer endpoints.', category: 'Developers', default: true },
  { key: 'analytics', name: 'Analytics', description: 'Usage and attendance analytics.', category: 'Insights', default: true },
  { key: 'scripture', name: 'Scripture and books', description: 'Bible and Qur\'an reader and host-synced verses.', category: 'Content', default: true },
  { key: 'discovery', name: 'Discovery', description: 'Public venue and event discovery.', category: 'Growth', default: true },
  { key: 'publicVenueCreation', name: 'Public venue creation', description: 'Signed-in users can create new venues.', category: 'Growth', default: true },
  { key: 'registration', name: 'Registration and invitations', description: 'New accounts, invitations and RSVPs.', category: 'Growth', default: true },
];

const SCOPE_ORDER = ['global', 'product', 'plan', 'account', 'venue', 'user'];
const SCOPES = SCOPE_ORDER.slice();
const BY_KEY = new Map(CATALOG.map((f) => [f.key, f]));

/** Environment kill-switch per feature (always wins, for emergencies). */
function envName(key) {
  return 'FEATURE_' + key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
}
function envDisabled(key) {
  const v = process.env[envName(key)];
  if (v === undefined || v === '') return false;
  return ['0', 'false', 'off', 'no'].includes(String(v).toLowerCase());
}

function parseJson(v, fallback) {
  if (v == null || v === '') return fallback;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch (_) { return fallback; }
}

module.exports = { CATALOG, SCOPES, SCOPE_ORDER, BY_KEY, envName, envDisabled, parseJson };
