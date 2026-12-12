// The CRM database: one JSON document holding every CRM table, written with
// compare-and-swap so each change is all-or-nothing (a transaction) and two
// writers can never overwrite each other. For one owner and hundreds of
// accounts this is fast and simple; the tables mirror a relational schema
// (ids and foreign keys) so moving to PostgreSQL later is a straight copy.
//
// Every write also keeps a rolling daily backup (crm/backups/YYYY-MM-DD).

import { initialData, DEFAULT_STAGES, LEGACY_STAGES } from './seed.js';

const KEY = 'crm/db';
const SCHEMA = 5;
// Quote numbers continue from here (a fresh business shouldn't send quote #3).
export const QUOTE_START = 1894;

// Ordered migrations. Each takes the data at version n-1 and returns version n.
const MIGRATIONS = [
  // 1: initial schema and seed data
  () => initialData(),
  // 2: expenses (bookkeeping), receipts kept in crm-files/receipts/
  (d) => ({ ...d, expenses: d.expenses || [], schema: 2 }),
  // 3: four-stage pipeline (Prospect, Verbal Yes, Confirmed, No); every deal moves
  // to the nearest new stage, and its history is kept.
  (d) => {
    const old = new Map((d.stages || []).map((s) => [s.id, s]));
    const to = (id) => LEGACY_STAGES[id] || { won: 'confirmed', lost: 'lost' }[old.get(id)?.kind] || 'prospect';
    const deals = (d.deals || []).map((x) => {
      const stageId = to(x.stageId);
      if (stageId === x.stageId) return x;
      return { ...x, stageId, stageHistory: [...(x.stageHistory || []), { from: x.stageId, stageId, at: new Date().toISOString(), by: 'pipeline update' }] };
    });
    return { ...d, stages: DEFAULT_STAGES.map((s) => ({ ...s })), deals, schema: 3 };
  },
  // 4: no data change (a removed feature briefly used this version; kept so live data stays valid)
  (d) => ({ ...d, schema: 4 }),
  // 5: quote numbers start at QUOTE_START. Quotes never finalized (no customer has
  // seen their number) are renumbered into the new sequence; finalized ones keep theirs.
  (d) => {
    const counters = { ...(d.counters || {}) };
    if ((counters.proposal || 0) >= QUOTE_START) return { ...d, schema: 5 };
    counters.proposal = QUOTE_START - 1;
    const order = (d.proposals || []).map((p, i) => [p, i]).sort(([a], [b]) => (a.createdAt || '').localeCompare(b.createdAt || ''));
    const renumber = new Map();
    for (const [p] of order) {
      const seen = p.link || (p.versions || []).some((v) => v.lockedAt) || p.status !== 'draft';
      if (seen) continue;
      counters.proposal++;
      renumber.set(p.id, `CA-${(p.createdAt || new Date().toISOString()).slice(0, 4)}-${counters.proposal}`);
    }
    const proposals = (d.proposals || []).map((p) => (renumber.has(p.id) ? { ...p, number: renumber.get(p.id) } : p));
    return { ...d, proposals, counters, schema: 5 };
  },
];

function migrate(data) {
  let d = data;
  for (let v = d?.schema || 0; v < SCHEMA; v++) d = MIGRATIONS[v](d);
  return d;
}

export class Conflict extends Error {}

export function createDb(store) {
  const read = async () => {
    const { value, etag } = await store.getRev(KEY);
    if (!value || (value.schema || 0) < SCHEMA) return transact((d) => d, { quiet: true }).then(() => read());
    return { data: value, etag };
  };

  /**
   * Run fn(data) and save the result atomically. fn may be called again if
   * someone else wrote in between, so it must only change `data`.
   */
  async function transact(fn, { quiet = false } = {}) {
    for (let attempt = 0; attempt < 10; attempt++) {
      const { value, etag } = await store.getRev(KEY);
      const data = migrate(value ? structuredClone(value) : null);
      const result = await fn(data);
      data.rev = (data.rev || 0) + 1;
      data.savedAt = new Date().toISOString();
      if (data.audit?.length > 4000) data.audit = data.audit.slice(-4000);
      if (data.webhookEvents?.length > 2000) data.webhookEvents = data.webhookEvents.slice(-2000);
      const ok = await store.setIf(KEY, data, etag);
      if (ok.ok) {
        if (!quiet) backup(data).catch((e) => console.error('backup failed', e));
        return result;
      }
      await new Promise((r) => setTimeout(r, 15 + Math.random() * 80 * (attempt + 1)));
    }
    throw new Conflict('The database is busy. Please try again.');
  }

  const backup = async (data) => {
    const day = new Date().toISOString().slice(0, 10);
    await store.set(`crm/backups/${day}`, data);
  };

  return { read: async () => (await read()).data, transact, KEY };
}
