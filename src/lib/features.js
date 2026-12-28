/**
 * Room/feature flags. Synchronous code reads these; the admin runtime switches
 * (src/features/vaenue/features.js) feed runtimeFlag() so a change in /admin/features
 * takes effect without a restart. Environment variables stay as emergency kill-switches.
 */
const { runtimeFlag } = require('./runtime-flags');

function envFlag(name, defaultOn = true) {
  const v = process.env[name];
  if (v === undefined || v === '') return defaultOn;
  return !['0', 'false', 'off', 'no'].includes(String(v).toLowerCase());
}

const DEFAULTS = {
  chat: ['FEATURE_CHAT', true],
  reactions: ['FEATURE_REACTIONS', true],
  mute: ['FEATURE_MUTE', true],
  deviceIcons: ['FEATURE_DEVICE_ICONS', true],
  schedule: ['FEATURE_SCHEDULE', true],
  content: ['FEATURE_CONTENT', true],
  moderation: ['FEATURE_MODERATION', true],
  waitingRoom: ['FEATURE_WAITING_ROOM', true],
  raisedHand: ['FEATURE_RAISED_HAND', true],
  activity: ['FEATURE_ACTIVITY', true],
  recording: ['FEATURE_RECORDING', true],
  templates: ['FEATURE_TEMPLATES', true],
  diagnostics: ['FEATURE_DIAGNOSTICS', true],
  // Vaenue additions (all on by default)
  stage: ['FEATURE_STAGE', true],
  polls: ['FEATURE_POLLS', true],
  qa: ['FEATURE_QA', true],
  comments: ['FEATURE_COMMENTS', true],
  scripture: ['FEATURE_SCRIPTURE', true],
  captions: ['FEATURE_CAPTIONS', true],
  ai: ['FEATURE_AI', true],
  discover: ['FEATURE_DISCOVER', true],
  // Vaenue platform switches (runtime/admin controlled)
  audioMeetings: ['FEATURE_AUDIO_MEETINGS', true],
  videoMeetings: ['FEATURE_VIDEO_MEETINGS', true],
  screenShare: ['FEATURE_SCREEN_SHARE', true],
  breakout: ['FEATURE_BREAKOUTS', true],
  transcription: ['FEATURE_TRANSCRIPTION', true],
};

// Runtime catalog keys → legacy flag names used by room plugins.
const RUNTIME_KEY = {
  chat: 'chat', reactions: 'reactions', waitingRoom: 'waitingRoom', breakouts: 'breakout',
  recording: 'recording', polls: 'polls', qa: 'qa', captions: 'captions',
  transcription: 'transcription', aiSummaries: 'ai', scripture: 'scripture',
  comments: 'comments', discovery: 'discover', pollsQa: 'polls',
  audioMeetings: 'audioMeetings', videoMeetings: 'videoMeetings', screenShare: 'screenShare',
  breakout: 'breakout', transcription: 'transcription',
};

const features = {};
for (const [key, [envName, def]] of Object.entries(DEFAULTS)) {
  Object.defineProperty(features, key, {
    enumerable: true,
    get() {
      const runtimeKey = RUNTIME_KEY[key];
      const r = runtimeKey ? runtimeFlag(runtimeKey) : undefined;
      return r === undefined ? envFlag(envName, def) : !!r;
    },
  });
}

module.exports = { features, envFlag, DEFAULTS };
