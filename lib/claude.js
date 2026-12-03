// Thin wrapper around the Anthropic Messages API.
// If no ANTHROPIC_API_KEY is set, this falls back to canned responses so the
// rest of the app (forms, dashboard, routing) can still be tested end-to-end
// before you've plugged in a real key.

const MODEL = process.env.CLAUDE_MODEL || 'claude-haiku-4-5';
const API_URL = 'https://api.anthropic.com/v1/messages';

// `tools` is optional (an array of Anthropic tool definitions) -- only the
// widget-chat route uses it today, for real-time calendar booking. Every
// other caller keeps working unchanged: `content` and `stopReason` are
// extra fields on the return value, not replacements for `text`/`demoMode`.
async function callClaude({ system, messages, maxTokens = 600, tools }) {
  const apiKey = process.env.ANTHROPIC_API_KEY;

  if (!apiKey) {
    // Visitors and customers can see this text, so it never mentions keys or
    // setup -- the developer message goes to the server log instead.
    if (!callClaude.warnedNoKey) {
      console.warn('ANTHROPIC_API_KEY is not set: AI replies are placeholders until it is added.');
      callClaude.warnedNoKey = true;
    }
    const demoText = "Sorry, I can't reply just now. Please try again in a few minutes.";
    return {
      text: demoText,
      demoMode: true,
      content: [{ type: 'text', text: demoText }],
      stopReason: 'end_turn',
    };
  }

  const body = { model: MODEL, max_tokens: maxTokens, system, messages };
  if (tools && tools.length) body.tools = tools;

  const response = await fetch(API_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Anthropic API error (${response.status}): ${errText}`);
  }

  const data = await response.json();
  const text = data.content?.map((block) => block.text || '').join('') || '';
  return { text, demoMode: false, content: data.content || [], stopReason: data.stop_reason };
}

module.exports = { callClaude };
