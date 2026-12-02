// Netlify entry point: every /api/* request is handled by src/app.js,
// with data kept in Netlify Blobs.
import { createApp } from '../../src/app.js';
import { netlifyStore } from '../../src/store.js';
import { appEnv } from './env.mjs';

let handle;
export default async (req) => {
  handle ??= createApp(await netlifyStore(), appEnv());
  return handle(req);
};

export const config = { path: '/api/*' };
