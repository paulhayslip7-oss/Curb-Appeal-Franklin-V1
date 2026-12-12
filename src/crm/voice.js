// Voice notes: a dictated transcript is turned into an organized CRM update
// by Claude (Anthropic API). Claude only proposes; the CRM applies the plan
// after validating every id and field against the database.
//
// Needs ANTHROPIC_API_KEY. Without it, voice notes are still saved as plain
// activities (the owner picks the customer).

import Anthropic from '@anthropic-ai/sdk';

export const VOICE_MODEL = 'claude-opus-5-5';

const str = { type: 'string' };
const nullableInt = { anyOf: [{ type: 'integer' }, { type: 'null' }] };
const obj = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });

// The shape Claude must return (structured outputs guarantee it parses).
export const PLAN_SCHEMA = obj({
  summary: str,
  organizedNote: str,
  activityType: { type: 'string', enum: ['call', 'email', 'text', 'in_person', 'meeting', 'note', 'other'] },
  account: obj({
    match: { type: 'string', enum: ['existing', 'new', 'none'] },
    accountId: str,
    newName: str,
    newKind: { type: 'string', enum: ['commercial', 'residential'] },
    market: { type: 'string', enum: ['Franklin', 'Brentwood', 'Nashville', 'Other', ''] },
  }),
  contact: obj({
    match: { type: 'string', enum: ['existing', 'new', 'none'] },
    contactId: str,
    firstName: str,
    lastName: str,
    title: str,
    email: str,
    phone: str,
  }),
  property: obj({ address: str, city: str, notes: str }),
  tasks: { type: 'array', items: obj({ title: str, due: str, priority: { type: 'string', enum: ['low', 'normal', 'high'] } }) },
  nextFollowUp: str,
  stageId: str,
  estimatedMonthlyCents: nullableInt,
  servicesOfInterest: { type: 'array', items: str },
  questions: { type: 'array', items: str },
});

// Scratch notes (typed, pasted or emailed in) can cover several customers at
// once: one update per customer.
export const LOST_REASON_CODES = ['price', 'competitor', 'diy', 'timing', 'no_response', 'scope', 'other'];
const { questions: _q, ...UPDATE_PROPS } = PLAN_SCHEMA.properties;
export const UPDATE_SCHEMA = obj({
  ...UPDATE_PROPS,
  lostReasonCode: { type: 'string', enum: [...LOST_REASON_CODES, ''] },
  lostReason: str,
  questions: { type: 'array', items: str },
});
export const NOTES_SCHEMA = obj({
  updates: { type: 'array', items: UPDATE_SCHEMA },
  questions: { type: 'array', items: str },
});

const NOTES_SYSTEM = `You sort scratch notes into the CRM of Curb Appeal, a lawn care and property maintenance company in Franklin, Brentwood and Nashville, Tennessee, owned by Paul Hayslip. Paul types or dictates these quickly between estimates, or forwards them by email, so expect shorthand, typos, fragments, and several customers in one note. An emailed note may include signatures, disclaimers or quoted earlier messages; ignore those.

Return one update per customer the note is about, in the order they appear. Skip lines that are about no customer (personal reminders to himself go in an update with account match "none").

For each update:
- summary: one sentence, past tense, saying what happened with this customer.
- organizedNote: only this customer's part, rewritten clearly as short "- " bullet lines. Keep every concrete detail (names, prices, lot details, gate codes, preferences, objections, timing). Add nothing Paul did not write.
- activityType: call, email, text, in_person, meeting, note or other. An estimate, walkthrough or site visit is in_person. Use note when unclear.
- account: match an existing account from the list only when the note clearly refers to it; copy accountId exactly. Residential customers are often listed by last name or street ("Smith Residence", "the Smiths on Lewisburg Pike"); match on name, street or contact. Use "new" for a household or business not in the list (newName: for a household use "<Last name> Residence" unless Paul names it differently; newKind residential unless it is clearly a business; market from the city if said, else ""). Otherwise "none". Leave unused fields as empty strings.
- contact: an existing contact (contactId copied exactly), a new person named in the note, or "none". Only an email or phone number that is written in the note; never guess one.
- property: a service address only if written, plus property notes (lot size, slopes, gates, beds, irrigation, dogs, access).
- tasks: concrete follow-ups Paul wrote or implied ("call back Tues", "send estimate", "check in after the holidays"). due is YYYY-MM-DD resolved from relative dates against today's date given in the message; "" when no date.
- nextFollowUp: YYYY-MM-DD when a follow-up date is stated or clearly implied, else "".
- stageId: only when the note clearly says where the customer stands. prospect = asked for an estimate, estimate scheduled, measured or sent. verbal_yes = said yes but has not confirmed a start. confirmed = confirmed / signed / ready to start. lost = said no, went with someone else, or not interested. "" when nothing changed.
- lostReasonCode and lostReason: only with stageId lost. price (too expensive), competitor (went with another company), diy (doing it themselves), timing (not now / maybe later), no_response (stopped responding), scope (needs services Curb Appeal does not offer), other. lostReason is a few words of detail in Paul's terms. Else "" and "".
- estimatedMonthlyCents: a monthly price Paul wrote for this customer, in whole cents ($180/mo is 18000; a weekly price times 4.33, rounded to the nearest dollar). null when none.
- servicesOfInterest: services the customer wants, in plain words (weekly mowing, mulch, leaf cleanup, aeration, shrub trimming).
- questions: what Paul should confirm about this customer (for example two accounts could match). Usually empty.

Top-level questions: anything about the note as a whole that is unclear. Usually empty.

Never invent prices, emails, phone numbers, addresses, names or dates. When unsure, leave the field empty and ask a short question.`;

const SYSTEM = `You organize dictated voice notes for the CRM of Curb Appeal, a premium residential and commercial property maintenance company in Franklin, Brentwood and Nashville, Tennessee, owned by Paul Hayslip. Paul records these notes on his phone after calls, site walkthroughs, meetings and drive-bys. Transcripts come from speech recognition, so expect missing punctuation and misheard words; interpret them sensibly.

Return a plan for updating the CRM:
- summary: one sentence, past tense, saying what happened.
- organizedNote: the note rewritten clearly for the record, as short paragraphs or "- " bullet lines. Keep every concrete detail Paul said (names, numbers, measurements, preferences, objections, gate codes, timing). Do not add anything he did not say.
- activityType: call, email, text, in_person, meeting, note or other. A site visit or walkthrough is in_person.
- account: match to an existing account from the provided list only when the note clearly refers to it (accountId must be copied exactly from the list). Use "new" only when Paul describes a business or household that is not in the list and wants it tracked; then give newName, newKind and market. Otherwise "none". Leave unused fields as empty strings.
- contact: an existing contact (contactId copied exactly from the list), a new person Paul mentions by name, or "none". Only include an email or phone number that Paul actually said; never guess one.
- property: a service address only if Paul said one, plus any property-specific notes (gates, slopes, irrigation, beds, access).
- tasks: concrete follow-ups Paul committed to or asked to be reminded about. due is YYYY-MM-DD, resolved from relative dates ("Thursday", "next week", "in two weeks") against today's date given in the message; use "" when no date was given.
- nextFollowUp: the next follow-up date for the deal (YYYY-MM-DD) if one is implied, else "".
- stageId: a stage id from the provided list only when the note clearly moves the deal (for example a walkthrough was scheduled, a proposal was requested, the customer said no). Else "".
- estimatedMonthlyCents: only if Paul stated a monthly figure, in whole cents; else null.
- servicesOfInterest: services the customer showed interest in, in plain words.
- questions: anything ambiguous Paul should confirm (for example two possible matching accounts). Keep it short; often empty.

Never invent prices, emails, phone numbers, addresses, names or dates. When unsure, leave the field empty and add a question.`;

// Receipts: read a receipt or invoice (PDF or photo) into expense fields.
const money = { anyOf: [{ type: 'integer' }, { type: 'null' }] };
export const RECEIPT_SCHEMA = obj({
  date: str, vendor: str, description: str,
  category: { type: 'string', enum: ['advertising', 'vehicle', 'contract_labor', 'equipment', 'insurance', 'fees', 'office', 'professional', 'rent', 'repairs', 'supplies', 'meals', 'travel', 'other'] },
  paymentMethod: { type: 'string', enum: ['card', 'bank', 'cash', 'check', 'other'] },
  paidWith: str, reference: str,
  subtotalCents: money, shippingCents: money, taxCents: money, totalCents: money,
});
const RECEIPT_SYSTEM = `You read receipts and invoices for Curb Appeal Franklin, a lawn care and landscape maintenance business in Franklin, Tennessee, and return the expense fields.

- date: the purchase or invoice date, YYYY-MM-DD. "" if none.
- vendor: the business that was paid, short (for example "MOO", "Home Depot").
- description: what was bought, in a few plain words (for example "Business cards, 100").
- category: the best fit. advertising covers business cards, flyers, door hangers, signs, ads and website costs. supplies covers mulch, seed, fertilizer, bags and other materials used on jobs. equipment covers mowers, trimmers, blowers and tools. vehicle covers gas and vehicle repairs. office covers software, phone and office supplies.
- paymentMethod and paidWith: how it was paid; paidWith is the card brand and last four digits if shown (for example "Visa 0956"), else "".
- reference: the order, invoice or receipt number, without "#". "" if none.
- Amounts in whole cents (54.00 is 5400). subtotalCents is items before shipping and tax; shippingCents includes handling; totalCents is what was charged. null when not shown.

Never invent anything. Leave a field empty or null when the document does not show it.`;

export function createVoiceAI(env, { client } = {}) {
  const configured = Boolean(env.ANTHROPIC_API_KEY) || Boolean(client);
  let anthropic = client || null;
  const fail = (err) => {
    if (err instanceof Anthropic.AuthenticationError) throw Object.assign(new Error('The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.'), { status: 502 });
    if (err instanceof Anthropic.RateLimitError) throw Object.assign(new Error('The AI service is busy. Try again in a minute.'), { status: 503 });
    if (err instanceof Anthropic.APIError) throw Object.assign(new Error(`The AI service had a problem (${err.status ?? 'network'}). Try again or enter it by hand.`), { status: 502 });
    throw err;
  };
  return {
    configured,
    model: VOICE_MODEL,
    /** Read a receipt (PDF or image bytes, base64) into expense fields. Nothing is saved. */
    async readReceipt({ base64, type }) {
      if (!configured) throw Object.assign(new Error('Receipt reading is not set up (ANTHROPIC_API_KEY). Enter the expense by hand.'), { status: 409 });
      anthropic ??= new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 55_000, maxRetries: 1 });
      const file = type === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } }
        : { type: 'image', source: { type: 'base64', media_type: type, data: base64 } };
      let res;
      try {
        res = await anthropic.beta.messages.create({
          model: VOICE_MODEL,
          max_tokens: 2000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          output_config: { effort: 'low', format: { type: 'json_schema', schema: RECEIPT_SCHEMA } },
          system: RECEIPT_SYSTEM,
          messages: [{ role: 'user', content: [file, { type: 'text', text: 'Read this receipt.' }] }],
        });
      } catch (err) { fail(err); }
      if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') throw Object.assign(new Error('That receipt could not be read. Enter it by hand.'), { status: 422 });
      try {
        return JSON.parse(res.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
      } catch {
        throw Object.assign(new Error('That receipt could not be read. Enter it by hand.'), { status: 502 });
      }
    },
    /** Sort a scratch note (possibly about several customers) into per-customer updates. Nothing is saved. */
    async organizeNotes({ text, context }) {
      if (!configured) throw Object.assign(new Error('AI note sorting is not set up yet (ANTHROPIC_API_KEY). Your note is saved; it will be sorted once the key is added.'), { status: 409 });
      anthropic ??= new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 55_000, maxRetries: 1 });
      const user = `Today is ${context.today} (${context.weekday}), time zone America/Chicago.\n\nDeal stages (id: name):\n${context.stages.map((s) => `${s.id}: ${s.name}`).join('\n')}\n\nAccounts and contacts:\n${JSON.stringify(context.accounts)}\n\nScratch note${context.source === 'email' ? ` (emailed in${context.subject ? `, subject "${context.subject}"` : ''})` : ''}:\n"""\n${text}\n"""`;
      let res;
      try {
        res = await anthropic.beta.messages.create({
          model: VOICE_MODEL,
          max_tokens: 16000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          output_config: { effort: 'medium', format: { type: 'json_schema', schema: NOTES_SCHEMA } },
          system: NOTES_SYSTEM,
          messages: [{ role: 'user', content: user }],
        });
      } catch (err) { fail(err); }
      if (res.stop_reason === 'refusal') throw Object.assign(new Error('The AI declined to sort this note. It is saved; add it to a customer by hand.'), { status: 422 });
      if (res.stop_reason === 'max_tokens') throw Object.assign(new Error('That note was too long to sort in one go. Split it into smaller notes.'), { status: 422 });
      try {
        const out = JSON.parse(res.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
        return { result: { updates: Array.isArray(out.updates) ? out.updates : [], questions: Array.isArray(out.questions) ? out.questions : [] }, model: res.model, usage: { input: res.usage.input_tokens, output: res.usage.output_tokens } };
      } catch {
        throw Object.assign(new Error('The AI response could not be read. Try sorting the note again.'), { status: 502 });
      }
    },
    async plan({ transcript, context }) {
      if (!configured) throw Object.assign(new Error('AI note organizing is not set up yet (ANTHROPIC_API_KEY).'), { status: 409 });
      anthropic ??= new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 55_000, maxRetries: 1 });
      const user = `Today is ${context.today} (${context.weekday}), time zone America/Chicago.\n\nDeal stages (id: name):\n${context.stages.map((s) => `${s.id}: ${s.name}`).join('\n')}\n\nAccounts and contacts:\n${JSON.stringify(context.accounts)}\n${context.hintAccountId ? `\nPaul recorded this note while viewing account ${context.hintAccountId}; prefer it unless the note is clearly about someone else.\n` : ''}\nVoice note transcript:\n"""\n${transcript}\n"""`;
      let res;
      try {
        res = await anthropic.beta.messages.create({
          model: VOICE_MODEL,
          max_tokens: 8000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          output_config: { effort: 'low', format: { type: 'json_schema', schema: PLAN_SCHEMA } },
          system: SYSTEM,
          messages: [{ role: 'user', content: user }],
        });
      } catch (err) {
        if (err instanceof Anthropic.AuthenticationError) throw Object.assign(new Error('The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.'), { status: 502 });
        if (err instanceof Anthropic.RateLimitError) throw Object.assign(new Error('The AI service is busy. Try again in a minute; your note is kept.'), { status: 503 });
        if (err instanceof Anthropic.APIError) throw Object.assign(new Error(`The AI service had a problem (${err.status ?? 'network'}). Your note is kept; try again.`), { status: 502 });
        throw err;
      }
      if (res.stop_reason === 'refusal') throw Object.assign(new Error('The AI declined to process this note. Save it as a plain note instead.'), { status: 422 });
      if (res.stop_reason === 'max_tokens') throw Object.assign(new Error('That note was too long to organize in one go. Save it as a plain note or split it.'), { status: 422 });
      const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
      try {
        return { plan: JSON.parse(text), model: res.model, usage: { input: res.usage.input_tokens, output: res.usage.output_tokens } };
      } catch {
        throw Object.assign(new Error('The AI response could not be read. Save it as a plain note instead.'), { status: 502 });
      }
    },
  };
}
