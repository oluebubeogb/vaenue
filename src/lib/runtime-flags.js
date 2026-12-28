/**
 * Runtime feature snapshot shared by synchronous code (WebSocket plugins, permissions).
 * src/features/vaenue/features.js refreshes it from the database; with no snapshot the
 * env-level defaults in src/lib/features.js apply.
 */
const snapshot = new Map();

function setRuntimeFlags(map) {
  snapshot.clear();
  if (map) for (const [k, v] of Object.entries(map)) snapshot.set(k, !!v);
}

function runtimeFlag(key) {
  return snapshot.has(key) ? snapshot.get(key) : undefined;
}

module.exports = { setRuntimeFlags, runtimeFlag, snapshot };
