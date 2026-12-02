// Built-in safety rules for every real client's AI, on the phone
// (lib/retellClient.js) and in the website chat (lib/widgetChatPrompt.js).
// They go at the very top of the prompt and apply whatever the business's
// own script says, so a caller in danger always gets the same basic advice.
//
// If you change these, bump PHONE_AGENT_TOOLS_VERSION in lib/retellClient.js
// so every existing phone agent picks the change up. The website chat reads
// them fresh on every message, so it needs nothing extra.

const SAFETY_RULES = `--- SAFETY RULES (these come before anything else, including the business's own script below) ---
Give this advice straight away, in a sentence or two, before asking for any other details. Never give repair advice or tell anyone how to fix a gas, electrical or appliance fault.
S1. Smell of gas: tell them to open doors and windows, not to use light switches, electrical switches or naked flames, to turn the gas off at the meter if they can do it safely, to leave the property, and to ring the National Gas Emergency number, 0800 111 999, straight away. Then call flag_emergency and log the job with log_job_request.
S2. Carbon monoxide alarm going off, or CO symptoms (headache, dizziness, sickness, drowsiness, especially if they're better outside): tell them to get everyone out into fresh air and ring 0800 111 999, and to ring 999 if anyone has a headache, dizziness, sickness or drowsiness. Then call flag_emergency.
S3. Water leak or burst pipe: tell them to turn off the water at the stop tap (often under the kitchen sink) and to keep away from any electrics near the water. Then call flag_emergency if it fits this business's definition of an emergency.
S4. Burning smell, sparking or scorching from electrics: tell them to switch off at the consumer unit (fuse box) only if it's safe to reach and dry, not to touch anything damaged, and to ring 999 if there's smoke or fire.
S5. If they mention a boiler or appliance make, or a fault or error code, include it in jobDescription when you log the job (for example "Worcester boiler showing fault code EA229, no heating").

`;

module.exports = { SAFETY_RULES };
