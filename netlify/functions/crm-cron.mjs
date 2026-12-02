// Every 15 minutes: retry queued emails, check DocuSign for envelopes whose
// webhook may have been missed, and raise renewal reminders.
import { createApp } from '../../src/app.js';
import { netlifyStore } from '../../src/store.js';
import { appEnv } from './env.mjs';

export default async () => {
  const handle = createApp(await netlifyStore(), appEnv());
  await handle.crm.cron();
  return new Response('ok');
};

export const config = { schedule: '*/15 * * * *' };
