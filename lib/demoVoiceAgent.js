// Settings for the public website's live voice demo agents only (see
// /api/demo/voice-agent in server.js). Client phone agents never use these.

const crypto = require('crypto');

// Short calls only, so the public demo can't run up long (paid) calls.
const DEMO_VOICE_MAX_CALL_MS = 3 * 60 * 1000;

// Field names and values from Retell's create-agent / update-agent API
// (checked against the official retell-sdk types).
function demoVoiceAgentSettings() {
  return {
    max_call_duration_ms: DEMO_VOICE_MAX_CALL_MS,
    // 0-1, default 1. Lower means it takes more speech to interrupt the
    // agent. On a phone's loudspeaker the agent's own voice echoing back
    // into the mic was cutting off its greeting ("Hi, welcome to Su--").
    interruption_sensitivity: 0.5,
    // Retell's strongest option: removes background noise AND background
    // speech, not just noise (the default is 'noise-cancellation').
    denoising_mode: 'noise-and-background-speech-cancellation',
  };
}

// A cached demo agent is refreshed whenever this hash changes. It covers
// the prompt AND the agent settings above, so changing a setting alone
// still reaches agents that already exist.
function demoAgentConfigHash(prompt, settings = demoVoiceAgentSettings()) {
  return crypto
    .createHash('sha256')
    .update(String(prompt))
    .update('\n')
    .update(JSON.stringify(settings))
    .digest('hex')
    .slice(0, 16);
}

// True if a stored demo agent was built with the current tools version,
// prompt and settings -- i.e. doesn't need a refresh.
function isDemoAgentCurrent(cached, { toolsVersion, prompt, settings = demoVoiceAgentSettings() }) {
  return Boolean(
    cached &&
      cached.agentId &&
      cached.toolsVersion === toolsVersion &&
      cached.promptHash === demoAgentConfigHash(prompt, settings)
  );
}

module.exports = { DEMO_VOICE_MAX_CALL_MS, demoVoiceAgentSettings, demoAgentConfigHash, isDemoAgentCurrent };
