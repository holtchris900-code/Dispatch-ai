// Business verification for a client's own UK phone number.
//
// UK numbers can't just be bought: Ofcom rules mean the phone provider
// (Telnyx) has to check who each number is for before it goes live. Telnyx
// cancels any UK number order that arrives without those details. So each
// client fills in a short form on their account page (business name,
// contact details, address, website, and a photo of their ID or Companies
// House certificate), and this file:
//
//   1. creates their address and uploads their document at Telnyx,
//   2. puts them in a Telnyx "requirement group" (Telnyx's name for a
//      bundle of verification details) and submits it for review,
//   3. orders a UK number tied to that group, and
//   4. checks the order until Telnyx activates it (usually within one
//      working day), then hands the number to Retell so it rings the
//      client's own AI agent.
//
// Steps 1-3 run when the form is submitted (submitVerification +
// orderNumberForClient). Step 4 (checkNumberOrder) is run by server.js on
// a timer and whenever the client opens their account page.
//
// NOTE: written against Telnyx's documented API (requirements,
// requirement_groups, addresses, documents, number_orders). Telnyx
// changes its regulatory forms from time to time, so any requirement this
// code can't recognise is reported back in `missing` -- server.js emails
// the founder so it can be filled in by hand in the Telnyx portal.

const { telnyxRequest } = require('./telnyxClient');
const { areaCodesForPostcode, landlineAreaCode } = require('./ukAreaCodes');

function isConfigured() {
  return !!(process.env.TELNYX_API_KEY && process.env.TELNYX_CONNECTION_ID);
}

// "07700 900123" -> "+447700900123". Leaves anything else as typed.
function toUkE164(phone) {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return digits;
  if (digits.startsWith('44')) return `+${digits}`;
  if (digits.startsWith('0')) return `+44${digits.slice(1)}`;
  return digits;
}

const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

// Returns an error message for the client, or null if everything needed
// is there.
function validateDetails(d) {
  const required = [
    ['businessName', 'your business name'],
    ['firstName', 'your first name'],
    ['lastName', 'your last name'],
    ['email', 'your email'],
    ['phone', 'your mobile number'],
    ['streetAddress', 'your street address'],
    ['town', 'your town or city'],
    ['postcode', 'your postcode'],
    ['website', 'a link to your business online'],
    ['documentBase64', 'a photo or scan of your ID or Companies House certificate'],
    ['documentFilename', 'a photo or scan of your ID or Companies House certificate'],
  ];
  for (const [key, label] of required) {
    if (!d || !String(d[key] || '').trim()) return `Please add ${label}.`;
  }
  if (!/^https?:\/\/\S+\.\S+/i.test(String(d.website).trim())) {
    return 'Please add the full web link, starting with https:// (your website, Facebook page or Checkatrade profile).';
  }
  const approxBytes = Math.floor(String(d.documentBase64).length * 0.75);
  if (approxBytes > MAX_DOCUMENT_BYTES) return 'That file is too big. Please use a photo or a PDF under 10MB.';
  if (d.proofBase64 && Math.floor(String(d.proofBase64).length * 0.75) > MAX_DOCUMENT_BYTES) {
    return 'Your proof of address file is too big. Please use a photo or a PDF under 10MB.';
  }
  return null;
}

// Telnyx's list of what UK local numbers currently need, as
// { id -> { name, type } }. type is one of textual, address, document.
async function getUkRequirementTypes(phoneNumberType) {
  const params = new URLSearchParams({
    'filter[country_code]': 'GB',
    'filter[phone_number_type]': phoneNumberType,
    'filter[action]': 'ordering',
  });
  const result = await telnyxRequest(`/requirements?${params.toString()}`);
  const types = {};
  for (const requirement of (result && result.data) || []) {
    for (const t of requirement.requirements_types || []) {
      if (t && t.id) types[t.id] = { name: String(t.name || ''), type: String(t.type || '') };
    }
  }
  return types;
}

// Name and type of one requirement, e.g. { name: 'Proof of Address (Recent
// Bill or Invoice)', type: 'document' }.
async function getRequirementType(id, cache) {
  if (cache[id]) return cache[id];
  try {
    const result = await telnyxRequest(`/requirement_types/${encodeURIComponent(id)}`);
    const t = (result && result.data) || result || {};
    cache[id] = { name: String(t.name || ''), type: String(t.type || '') };
  } catch (err) {
    cache[id] = { name: '', type: '' };
  }
  return cache[id];
}

async function getGroup(requirementGroupId) {
  const result = await telnyxRequest(`/requirement_groups/${encodeURIComponent(requirementGroupId)}`);
  return (result && result.data) || result || {};
}

function useCaseText(d) {
  const trade = d.trade ? `${d.trade} ` : '';
  return `This number will be sub-allocated to ${d.businessName.trim()}, a UK ${trade}business (the end user named on this order), for use as their main inbound customer phone line. Calls are answered by an AI receptionist provided by Dispatch AI on their behalf.`;
}

function contactText(d) {
  return `Contact: ${d.firstName.trim()} ${d.lastName.trim()} | Business: ${d.businessName.trim()} | ${d.email.trim()} | ${toUkE164(d.phone)}`;
}

// Works out what to put in one requirement, from its name and type.
// Returns null if it's not one this code recognises.
function valueFor(typeInfo, d, ids) {
  const name = typeInfo.name.toLowerCase();
  const type = typeInfo.type.toLowerCase();
  if (type === 'address') return ids.addressId;
  if (type === 'document') {
    if (/address|bill|invoice|utility|statement/.test(name)) return ids.proofDocumentId || ids.documentId;
    return ids.documentId;
  }
  if (/website|url|web page|webpage/.test(name)) return d.website.trim();
  if (/use case|purpose|usage|how .* used/.test(name)) return useCaseText(d);
  if (/^(business|company) name/.test(name)) return d.businessName.trim();
  if (/contact|name|email/.test(name)) return contactText(d);
  return null;
}

// Steps 1-2. Returns { requirementGroupId, missing: [requirement names] }.
// Throws if Telnyx rejects something (the caller shows a friendly message).
async function submitVerification({ clientId, details: d }) {
  const address = await telnyxRequest('/addresses', {
    method: 'POST',
    body: {
      first_name: d.firstName.trim(),
      last_name: d.lastName.trim(),
      business_name: d.businessName.trim(),
      phone_number: toUkE164(d.phone),
      street_address: d.streetAddress.trim(),
      extended_address: d.addressLine2 ? String(d.addressLine2).trim() : undefined,
      locality: d.town.trim(),
      postal_code: d.postcode.trim().toUpperCase(),
      country_code: 'GB',
      customer_reference: `dispatch-${clientId}`,
    },
  });
  const addressId = address && address.data && address.data.id;

  const base64 = String(d.documentBase64).replace(/^data:[^,]*,/, '');
  const document = await telnyxRequest('/documents', {
    method: 'POST',
    body: { file: base64, filename: String(d.documentFilename).slice(0, 120), customer_reference: `dispatch-${clientId}` },
  });
  const documentId = document && document.data && document.data.id;

  let proofDocumentId = null;
  if (d.proofBase64 && d.proofFilename) {
    const proof = await telnyxRequest('/documents', {
      method: 'POST',
      body: {
        file: String(d.proofBase64).replace(/^data:[^,]*,/, ''),
        filename: String(d.proofFilename).slice(0, 120),
        customer_reference: `dispatch-${clientId}`,
      },
    });
    proofDocumentId = proof && proof.data && proof.data.id;
  }

  const ids = { addressId, documentId, proofDocumentId };
  const { requirementGroupId, missing, submitError } = await fillRequirementGroup({ clientId, phoneNumberType: 'local', details: d, ids });

  // A second group for a UK-wide 03 number, used only when no local number
  // is available. Never allowed to break the local flow above: any problem
  // is logged and the national group is simply left out.
  let nationalRequirementGroupId = null;
  let nationalMissing = [];
  try {
    const national = await fillRequirementGroup({ clientId, phoneNumberType: 'national', details: d, ids });
    nationalRequirementGroupId = national.requirementGroupId;
    nationalMissing = national.missing;
    if (national.submitError) console.error(`Telnyx national group ${nationalRequirementGroupId} pre-approval submit failed:`, national.submitError);
  } catch (err) {
    console.error(`Telnyx national requirement group for client ${clientId} failed (local number unaffected):`, err.message || err);
  }

  return { requirementGroupId, missing, submitError, nationalRequirementGroupId, nationalMissing };
}

// Creates a GB requirement group for one number type ('local' or
// 'national'), fills it from the client's details, checks Telnyx kept every
// value, and submits it for pre-approval. Returns { requirementGroupId,
// missing, submitError }; throws if the group can't be created.
async function fillRequirementGroup({ clientId, phoneNumberType, details: d, ids }) {
  const group = await telnyxRequest('/requirement_groups', {
    method: 'POST',
    body: { country_code: 'GB', phone_number_type: phoneNumberType, action: 'ordering', customer_reference: `dispatch-${clientId}` },
  });
  const groupData = (group && group.data) || group || {};
  const requirementGroupId = groupData.id;
  if (!requirementGroupId) throw new Error(`Telnyx did not return a ${phoneNumberType} requirement group id`);

  // Fill in exactly the requirements Telnyx put on this group -- read back
  // from the group itself, since those ids are the only ones it accepts.
  // Falls back to Telnyx's general UK list if the group comes back empty.
  const typeCache = {};
  let groupRequirements = groupData.regulatory_requirements || [];
  if (!groupRequirements.length) groupRequirements = (await getGroup(requirementGroupId)).regulatory_requirements || [];
  let neededIds = groupRequirements.map((r) => r.requirement_id).filter(Boolean);
  if (!neededIds.length) {
    const types = await getUkRequirementTypes(phoneNumberType);
    Object.assign(typeCache, types);
    neededIds = Object.keys(types);
  }

  const values = [];
  const missing = [];
  for (const id of neededIds) {
    const fromGroup = groupRequirements.find((r) => r.requirement_id === id) || {};
    const info = await getRequirementType(id, typeCache);
    if (!info.type && fromGroup.field_type) info.type = String(fromGroup.field_type);
    const value = valueFor(info, d, ids);
    if (value) values.push({ requirement_id: id, field_value: String(value) });
    else missing.push(info.name || id);
  }
  console.log(
    `Telnyx ${phoneNumberType} requirement group ${requirementGroupId}: filling ${values.length} of ${neededIds.length} requirements` +
      (missing.length ? ` (not filled: ${missing.join('; ')})` : '')
  );

  await telnyxRequest(`/requirement_groups/${encodeURIComponent(requirementGroupId)}`, {
    method: 'PATCH',
    body: { regulatory_requirements: values },
  });

  // Check Telnyx actually kept every value, so an empty group is caught
  // here instead of silently stalling the order.
  const saved = await getGroup(requirementGroupId);
  for (const r of saved.regulatory_requirements || []) {
    if (!r.field_value) {
      const info = await getRequirementType(r.requirement_id, typeCache);
      const label = info.name || r.requirement_id;
      if (!missing.includes(label)) missing.push(label);
    }
  }

  // Pre-approval makes the number activate within minutes once approved.
  let submitError = null;
  try {
    await telnyxRequest(`/requirement_groups/${encodeURIComponent(requirementGroupId)}/submit_for_approval`, { method: 'POST' });
  } catch (err) {
    submitError = err.message || String(err);
    console.error('Telnyx pre-approval submit failed:', submitError);
  }

  return { requirementGroupId, missing, submitError };
}

// Picks a number customers will see as local. Tries, in order: the
// business's own landline area code, their town, the main area codes for
// their postcode, then any UK number. Each step quietly moves on if it
// finds nothing or the search errors.
async function findUkNumber({ town, postcode, phone, serviceArea, preferredAreaCode, nationalRequirementGroupId } = {}) {
  const firstNumber = async (extra, mustStartWith, phoneNumberType = 'local') => {
    const params = new URLSearchParams({ 'filter[country_code]': 'GB', 'filter[phone_number_type]': phoneNumberType, 'filter[limit]': '5' });
    for (const [key, value] of Object.entries(extra)) params.set(key, value);
    try {
      const result = await telnyxRequest(`/available_phone_numbers?${params.toString()}`);
      const numbers = ((result && result.data) || []).map((n) => n.phone_number).filter(Boolean);
      return numbers.find((n) => !mustStartWith || n.startsWith(mustStartWith)) || null;
    } catch (err) {
      return null;
    }
  };
  const byAreaCode = (code) => firstNumber({ 'filter[national_destination_code]': code }, `+44${code}`);

  const codes = [];
  const preferred = String(preferredAreaCode || '').replace(/\D/g, '').replace(/^0/, '');
  if (preferred) codes.push(preferred);
  const own = landlineAreaCode(phone);
  if (own && own !== preferred) codes.push(own);
  const tried = new Set();

  const local = (phoneNumber) => ({ phoneNumber, numberType: 'local' });
  for (const code of codes) {
    tried.add(code);
    const n = await byAreaCode(code);
    if (n) return local(n);
  }
  if (town) {
    const n = await firstNumber({ 'filter[locality]': town });
    if (n) return local(n);
  }
  for (const code of [...areaCodesForPostcode(postcode), ...areaCodesForPostcode(serviceArea)]) {
    if (tried.has(code)) continue;
    tried.add(code);
    const n = await byAreaCode(code);
    if (n) return local(n);
  }
  // Nothing local to the business: a UK-wide 03 number reads better than a
  // number from the other end of the country. Only when the client's
  // national requirement group is approved (server.js only passes it then).
  if (nationalRequirementGroupId) {
    const national = await findNationalNumber(firstNumber);
    if (national) return { phoneNumber: national, numberType: 'national' };
  }
  const fallback = await firstNumber(process.env.TELNYX_NUMBER_LOCALITY ? { 'filter[locality]': process.env.TELNYX_NUMBER_LOCALITY } : {});
  if (fallback) return local(fallback);
  const anyUk = await firstNumber({});
  if (anyUk) return local(anyUk);
  throw new Error('No UK numbers available from Telnyx right now');
}

// UK-wide 03 numbers any business may use: 0330 first, then 0333. (0300
// and 0303 are reserved for public bodies and charities, so never used.)
const NATIONAL_PREFIXES = ['+44330', '+44333'];

async function findNationalNumber(firstNumber) {
  for (const prefix of NATIONAL_PREFIXES) {
    const code = prefix.slice(3); // '+44330' -> '330'
    const n = await firstNumber({ 'filter[national_destination_code]': code }, prefix, 'national');
    if (n) return n;
  }
  // Some searches ignore the area-code filter: look through a plain
  // national search for an allowed prefix, still in order of preference.
  for (const prefix of NATIONAL_PREFIXES) {
    const n = await firstNumber({}, prefix, 'national');
    if (n) return n;
  }
  return null;
}

// Step 3. Returns { orderId, phoneNumber }.
async function orderNumberForClient({ clientId, requirementGroupId, nationalRequirementGroupId, town, postcode, phone, serviceArea, preferredAreaCode }) {
  const { phoneNumber, numberType } = await findUkNumber({ town, postcode, phone, serviceArea, preferredAreaCode, nationalRequirementGroupId });
  const groupForNumber = numberType === 'national' ? nationalRequirementGroupId : requirementGroupId;
  const order = await telnyxRequest('/number_orders', {
    method: 'POST',
    body: {
      phone_numbers: [{ phone_number: phoneNumber, requirement_group_id: groupForNumber }],
      connection_id: process.env.TELNYX_CONNECTION_ID,
      customer_reference: `dispatch-${clientId}`,
    },
  });
  const orderId = order && order.data && order.data.id;
  if (!orderId) throw new Error('Telnyx did not return a number order id');
  return { orderId, phoneNumber, numberType };
}

// Telnyx's review of the business details. Returns 'approved', 'rejected'
// (declined/expired -- the client needs to send details again) or 'pending'.
async function checkGroupStatus(requirementGroupId) {
  const group = await getGroup(requirementGroupId);
  const status = String(group.status || '').toLowerCase();
  if (status === 'approved') return 'approved';
  if (['declined', 'rejected', 'expired', 'unapproved'].includes(status)) return 'rejected';
  return 'pending';
}

// Gives a number back to Telnyx so it stops being billed. Quietly does
// nothing if Telnyx no longer has it.
async function releaseNumber(phoneNumber) {
  const params = new URLSearchParams({ 'filter[phone_number]': phoneNumber });
  const found = await telnyxRequest(`/phone_numbers?${params.toString()}`);
  const record = found && found.data && found.data[0];
  if (!record || !record.id) return { released: false, note: 'not found in Telnyx' };
  await telnyxRequest(`/phone_numbers/${encodeURIComponent(record.id)}`, { method: 'DELETE' });
  return { released: true };
}

// Step 4. Returns 'pending', 'success' or 'failed'.
async function checkNumberOrder(orderId) {
  const order = await telnyxRequest(`/number_orders/${encodeURIComponent(orderId)}`);
  const status = String((order && order.data && order.data.status) || '').toLowerCase();
  if (status === 'success') return 'success';
  if (['failure', 'failed', 'cancelled', 'canceled', 'deleted'].includes(status)) return 'failed';
  return 'pending';
}

module.exports = {
  isConfigured,
  validateDetails,
  submitVerification,
  orderNumberForClient,
  checkNumberOrder,
  checkGroupStatus,
  releaseNumber,
  toUkE164,
};
