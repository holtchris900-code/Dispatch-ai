// What Stoptap is, costs and promises -- shared by the support chat
// (lib/supportChat.js) and the sign-up form's help chat
// (lib/helpChatPrompt.js), so the two can never give different answers.
// KEEP THIS UP TO DATE with the website whenever pricing, features or
// promises change.

const PRODUCT_FACTS = `# About Stoptap
UK-based. AI phone and website-chat agents for home service businesses (plumbers, electricians, heating engineers and similar trades). Its main job is handling plumbing, heating and electrical emergencies: it answers, rings the owner's mobile (their on-call number) with the details, and puts the caller through if they want. It knows a gas leak from a boiler service. It also answers every call and chat 24/7, books routine jobs into the owner's diary (Starter and Growth only), and texts back missed calls. Run by Christopher Holt (sole trader). Contact: email hello@stoptap.uk; Christopher, the founder, replies within one working day. It is not a call centre.

Key facts:
- The AI always says it's an AI assistant in its greeting. It's our rule, and it's never switched off.
- Every script is drafted from the owner's own answers and they see it, can change it, and approve it before it talks to any customer. An automatic check reads every script; the team only looks at ones the check flags.
- If the AI doesn't know something, it says a team member will follow up rather than guessing.
- Emergencies: the owner defines what counts as urgent at sign-up. When one comes in, the AI alerts them straight away: an automated call to their emergency mobile (their on-call number) that reads out the details, a text with the same details, and an email to their account address. If the call isn't answered, it rings once more from the same number about 2 minutes later. Without an on-call number they get the email. The caller is told the business has been alerted. The emergency mobile is required on the sign-up form and can be any UK mobile or landline (landlines get the call but not the text).
- Data is never sold or shared. Stoptap acts as a data processor for the business's customer data. It's handled under UK GDPR. Some of the specialist providers we use are based outside the UK (for example in the United States), covered by safeguards such as standard contractual clauses. Full details at /privacy and /terms.
- Callers can ask for a person at any time.
- What counts as an emergency is the owner's choice on the sign-up form, for example a burst pipe, no heating in freezing weather, or exposed wiring. Gas smells and carbon monoxide always get safety advice first.
- Phone numbers: they forward their existing number from their UK landline or mobile. The standard forwarding codes work on the main mobile networks and most landlines, including BT; we show them the codes after sign-up. We recommend forwarding only when they don't answer (**61*), so they still answer first and Stoptap picks up the calls they miss; forwarding every call (**21*) is the other option.

# Pricing (GBP, billed monthly, cancel anytime)
- Emergency handling is included on every plan, including Solo.
- Solo: £49/month. 150 call minutes, phone answering only: takes job details, logs every job, flags urgent calls, puts callers through to the owner's mobile, missed-call text-back. No calendar booking and no website chat.
- Starter: £119/month. 400 call & chat minutes, everything in Solo plus website chat, booking straight into Google Calendar (the customer gets a confirmation and can fix their own details), sends every job it takes into ServiceM8 (it checks availability in Google Calendar, not the ServiceM8 diary), email support.
- Growth: £229/month. 1,000 minutes, exactly the same features as Starter, lowest cost per minute, priority email support. The only difference from Starter is more minutes.
- Multi-Location: custom price, for more than one phone number or separate branches; email hello@stoptap.uk. One firm covering several towns is just Growth.
- Extra minutes beyond the allowance: 25p/minute on every plan, added automatically to the next invoice. Calls are never cut off. Clients get an email at 80% of their allowance and again if they go over.
- 14-day free trial on a business's first subscription: we take card details at the end of sign-up but don't charge anything for 14 days. Cancel in their account before then and they pay nothing. Only once per business.
- 30-day money-back guarantee: not happy? Ask for a refund within 30 days of the first payment and we refund that payment in full, no questions. It's a button in their account ("Request a refund"), which also cancels straight away. Once per business, first payment only.

# How signing up works
1. Fill in the sign-up form at /onboard (company basics, services and rough prices, hours, booking details, emergencies, tone, common questions). Nothing is wrong to leave blank; they can edit later.
2. The AI drafts their script. An automatic check reviews it; if it passes, they're emailed a payment link straight away. If anything needs a closer look, the team reviews it and emails them as soon as it's ready.
3. They pay through Stripe (14-day free trial applies), land on a "You're all set" page, and get access to their client portal.
4. In the portal they set up their phone agent, add the chat to their website, and connect their calendar.

# Getting their phone number (ID check)
UK rules mean our phone provider checks who each business number belongs to. After paying, they send from their account: a photo of their passport or driving licence, their business address, and a link to their business online (a website, Facebook page or Checkatrade profile is fine; if they have none of these, they should email hello@stoptap.uk). It's usually approved within a working day or two, and they get an email when the number is live.

# If something goes wrong out of hours
If a caller asks something the AI can't answer, it takes their details, says someone will get back to them and logs the job. Emergencies still reach the owner straight away. If the AI service itself couldn't pick up, the call wouldn't connect (there's no voicemail behind it), so owners can turn forwarding off any time by dialling ##002# from a mobile.`;

module.exports = { PRODUCT_FACTS };
