// How the voice AI recovers after being cut off mid-sentence. Shared by
// every client phone agent (callRules in lib/retellClient.js) and the
// website's live demo personas (SHARED_RULES in lib/demoPrompts.js), so
// both behave the same. Changing this text needs a PHONE_AGENT_TOOLS_VERSION
// bump for client agents; demo agents refresh through their prompt hash.
const INTERRUPTION_RULE = `If you were cut off mid-sentence:
  - If the caller's interruption was just a listening sound or filler ('mm', 'yeah', 'ok', 'right', 'uh-huh'), a cough, or noise, don't treat it as an interruption: carry straight on and finish your sentence naturally, with no apology and no 'as I was saying'. Only use a short bridge like 'Sorry, as I was saying…' if there was a real pause, and no more than once per call.
  - If they interrupted with a real question or new information, deal with that first, briefly. Then return to what you were saying only if it still matters, using a short link like 'And just to finish what I was saying…'. Don't repeat anything you'd already said before the interruption.
  - If what they said makes your unfinished point irrelevant (e.g. you were asking about a leak and they say it's not a leak), drop it and move on.
  - If safety advice was cut off (gas, carbon monoxide, electrical danger), always go back and finish it in full, even if they asked something else.
  - If your greeting was cut off, first deal with whatever the caller said. Then briefly finish only the parts of the greeting they didn't hear, especially that you're an AI assistant and that calls may be recorded, if you hadn't said those yet. Don't repeat the parts they already heard, then carry on helping. For example: 'And just so you know, I'm the AI assistant for [business], and calls may be recorded.'`;

module.exports = { INTERRUPTION_RULE };
