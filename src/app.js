// The whole API as one function: handle(Request) -> Response.
// It is written against web-standard Request/Response so the same code runs
// under the plain Node server (server.js) and as a Netlify Function.

import crypto from 'node:crypto';
import { lookupAddress, suggestAddresses } from './geo.js';
import { createToken, hashPassword, newId, readToken, safeEqual, userIdFor, verifyPassword } from './auth.js';
import { ADDONS, DEFAULT_PRICING, computeQuote, mergePricing, planTasks } from '../public/js/pricing.js';
import { DEFAULT_TERMS, agreementText } from '../public/js/agreement.js';
import { createSecurity, ADMIN_SESSION_HOURS } from './crm/security.js';
import { createCrm } from './crm/routes.js';
import { createMailer, templates } from './crm/email.js';

export const STATUSES = ['estimate', 'lead', 'contacted', 'walkthrough', 'client', 'lost'];
const COOKIE = 'ca_session';
const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
const MAX_PHOTOS_PER_VISIT = 12;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const bad = (message, status = 400) => { throw new HttpError(status, message); };

// ---------- validation helpers ----------
const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const numIn = (v, lo, hi, fallback = 0) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : fallback);
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

function cleanMeasurements(m = {}) {
  return {
    lotSqft: Math.round(numIn(m.lotSqft, 0, 500000)),
    lawnSqft: Math.round(numIn(m.lawnSqft, 0, 500000)),
    canopySqft: Math.round(numIn(m.canopySqft, 0, 500000)),
    buildingSqft: Math.round(numIn(m.buildingSqft, 0, 100000)),
    hardscapeSqft: Math.round(numIn(m.hardscapeSqft, 0, 200000)),
    bedSqft: Math.round(numIn(m.bedSqft, 0, 100000)),
    shrubCount: Math.round(numIn(m.shrubCount, 0, 500)),
    treeCount: Math.round(numIn(m.treeCount, 0, 500)),
    edited: Boolean(m.edited),
  };
}
function cleanSelections(s = {}) {
  const addons = {};
  for (const a of ADDONS) if (s.addons?.[a.key]) addons[a.key] = true;
  return { addons, dogs: Math.round(numIn(s.dogs, 1, 8, 1)) };
}
function cleanRing(ring) {
  if (!Array.isArray(ring) || ring.length < 3 || ring.length > 40) return null;
  const out = ring.map((p) => [numIn(p?.[0], -180, 180, NaN), numIn(p?.[1], -90, 90, NaN)]);
  return out.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])) ? out : null;
}

// ---------- very small in-memory rate limiter (per server instance) ----------
const hits = new Map();
function rateLimit(req, bucket, max, windowMs = 60_000) {
  const ip = req.headers.get('x-nf-client-connection-ip') || req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= max) bad('Too many requests — please wait a minute and try again.', 429);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) hits.clear();
}

/**
 * @param store storage backend (see store.js)
 * @param env   { ADMIN_EMAIL, ADMIN_PASSWORD, SESSION_SECRET }
 */
export function createApp(store, env = {}, opts = {}) {
  let secretPromise;
  const getSecret = () =>
    (secretPromise ??= (async () => {
      if (env.SESSION_SECRET) return env.SESSION_SECRET;
      let saved = await store.get('config/secret');
      if (!saved) {
        saved = { value: newId(32) };
        await store.set('config/secret', saved);
      }
      return saved.value;
    })());
  // Pricing changes rarely, so keep it for a minute, and if storage is
  // unreachable fall back to the last known (or built-in) prices rather than
  // failing the page.
  let pricingCache = { at: 0, value: null };
  const getPricing = async () => {
    if (pricingCache.value && Date.now() - pricingCache.at < 60_000) return structuredClone(pricingCache.value);
    try {
      pricingCache = { at: Date.now(), value: mergePricing(await store.get('config/pricing')) };
    } catch (err) {
      console.error('pricing read failed', err);
      if (!pricingCache.value) return mergePricing(null);
    }
    return structuredClone(pricingCache.value);
  };

  const security = createSecurity(store, env);
  async function session(req) {
    const m = (req.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
    const s = m ? readToken(m[1], await getSecret()) : null;
    // Admin sessions end when the password changes or on "sign out everywhere".
    // They also end if the owner email (ADMIN_EMAIL) changes.
    if (s?.role === 'admin' && (s.sv !== (await security.sessionVersion()) || s.em !== String(env.ADMIN_EMAIL || '').toLowerCase())) return null;
    return s;
  }
  async function sessionCookie(req, data) {
    const secure = new URL(req.url).protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';
    const admin = data?.role === 'admin';
    const days = admin ? ADMIN_SESSION_HOURS / 24 : 30;
    const value = data ? createToken(data, await getSecret(), days) : '';
    return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=${admin ? 'Strict' : 'Lax'}; Max-Age=${data ? Math.round(days * 86400) : 0}${secure ? '; Secure' : ''}`;
  }
  const clientIp = (req) => req.headers.get('x-nf-client-connection-ip') || req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
  const adminLogin = async (req) => json({ user: { id: 'admin', email: env.ADMIN_EMAIL.toLowerCase(), name: 'Owner', role: 'admin' } }, 200, { 'set-cookie': await sessionCookie(req, { uid: 'admin', role: 'admin', em: env.ADMIN_EMAIL.toLowerCase(), sv: await security.sessionVersion() }) });
  // After the password (and code, if on): either a session, or the one-time
  // setup step when the owner is still on the temporary ADMIN_PASSWORD.
  const finishAdminSignIn = async (req, ip) => {
    if (await security.needsSetup()) return json({ needsSetup: true, email: env.ADMIN_EMAIL.toLowerCase(), ticket: createToken({ stage: 'setup', ip }, `${await getSecret()}:setup`, 15 / 1440) });
    return adminLogin(req);
  };
  const requireUser = async (req) => (await session(req)) || bad('Please sign in.', 401);
  const requireAdmin = async (req) => {
    const s = await session(req);
    if (s?.role !== 'admin') bad('Admin sign-in required.', s ? 403 : 401);
    return s;
  };
  const body = async (req) => {
    try {
      const data = await req.json();
      return data && typeof data === 'object' ? data : {};
    } catch {
      return bad('Invalid request body.');
    }
  };

  const getProperty = async (id) => (/^[A-Za-z0-9]{6,24}$/.test(id) ? store.get(`properties/${id}`) : null);
  const saveProperty = (p) => store.set(`properties/${p.id}`, { ...p, updatedAt: new Date().toISOString() });
  const allProperties = async () => (await Promise.all((await store.list('properties/')).map((k) => store.get(k)))).filter(Boolean);
  const visitsFor = async (id) =>
    (await Promise.all((await store.list(`visits/${id}/`)).map((k) => store.get(k))))
      .filter(Boolean)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.createdAt < b.createdAt ? 1 : -1));

  // What a customer is allowed to see of a property record.
  const publicProperty = (p) => {
    const { claimHash, adminNotes, ...rest } = p;
    return rest;
  };
  const canAccess = (p, s, claimToken) =>
    s?.role === 'admin' || (p.userId && s?.uid === p.userId) || (!p.userId && claimToken && p.claimHash && safeEqual(claimToken, p.claimHash));

  async function attachEstimate(userId, estimateId, claimToken) {
    if (!estimateId) return;
    const p = await getProperty(String(estimateId));
    if (!p || p.userId || !claimToken || !safeEqual(claimToken, p.claimHash)) return;
    p.userId = userId;
    if (p.status === 'estimate') p.status = 'lead';
    await saveProperty(p);
  }

  const routes = [
    // ---------- public ----------
    // Pricing for the estimator. The owner's cost assumptions stay private.
    ['GET', '/api/config', async (req) => {
      const { labor, ...pricing } = await getPricing();
      const reviews = (await store.get('config/reviews').catch((err) => (console.error('reviews read failed', err), null)))?.reviews || [];
      return json({ pricing: (await session(req))?.role === 'admin' ? { ...pricing, labor } : pricing, reviews });
    }],

    // Type-ahead for the address box.
    ['GET', '/api/suggest', async (req, url) => {
      rateLimit(req, 'suggest', 150);
      const q = str(url.searchParams.get('q'), 120);
      return json({ suggestions: q.length >= 3 ? await suggestAddresses(q) : [] });
    }],

    ['GET', '/api/lookup', async (req, url) => {
      rateLimit(req, 'lookup', 20);
      const address = str(url.searchParams.get('address'), 160);
      if (address.length < 6 || !/\d/.test(address)) bad('Please enter a full street address, including the house number.');
      const found = await lookupAddress(address);
      if (!found) bad("We couldn't find that address. Check the spelling and include the city and state.", 404);
      return json(found);
    }],

    // The home page's "Get started" form.
    ['POST', '/api/inquiries', async (req) => {
      rateLimit(req, 'inquiry', 8);
      const b = await body(req);
      const first = str(b.firstName, 40);
      const last = str(b.lastName, 40);
      const phone = str(b.phone, 30);
      const email = str(b.email, 120).toLowerCase();
      const address = str(b.address, 160);
      if (!first || !last) bad('Please enter your first and last name.');
      if (phone.replace(/\D/g, '').length < 7) bad('Please enter a phone number.');
      if (!isEmail(email)) bad('Please enter a valid email address.');
      if (address.length < 5) bad('Please enter the address for service.');
      const commercial = b.kind === 'commercial';
      const business = str(b.business, 100);
      if (commercial && !business) bad('Please enter the business name.');
      const keys = Array.isArray(b.services) ? b.services.slice(0, 20).map((k) => str(k, 60)).filter(Boolean) : [];
      // Commercial services are their own list, kept as the labels the visitor ticked.
      const selections = cleanSelections(commercial ? {} : { addons: Object.fromEntries(keys.map((k) => [k, true])) });
      const measurements = cleanMeasurements({});
      const p = {
        id: newId(),
        userId: null,
        claimHash: newId(18),
        status: 'lead',
        address,
        lat: 0,
        lon: 0,
        lot: [],
        lotSource: 'estimate',
        measurements,
        selections,
        quote: computeQuote(await getPricing(), measurements, selections),
        finalMonthly: null,
        nextVisit: null,
        adminNotes: '',
        agreement: null,
        inquiry: {
          name: `${first} ${last}`, phone, email, wantsCore: !commercial && keys.includes('mowing'), at: new Date().toISOString(),
          ...(/^[a-z0-9-]{2,40}$/i.test(String(b.source || '')) ? { source: String(b.source).toLowerCase() } : {}),
          ...(commercial
            ? { kind: 'commercial', business, propertyType: str(b.propertyType, 60), services: keys, notes: str(b.notes, 1500) }
            : Array.isArray(b.serviceLabels) ? { services: b.serviceLabels.slice(0, 20).map((l) => str(l, 60)).filter(Boolean) } : {}),
        },
        messages: [],
        createdAt: new Date().toISOString(),
      };
      await saveProperty(p);
      return json({ ok: true }, 201);
    }],

    // Properties over an acre skip the calculator: the visitor leaves their
    // details and the owner follows up with a formal proposal.
    ['POST', '/api/proposal-requests', async (req) => {
      rateLimit(req, 'proposal', 8);
      const b = await body(req);
      const name = str(b.name, 80);
      const phone = str(b.phone, 30);
      const email = str(b.email, 120).toLowerCase();
      const address = str(b.address, 160);
      if (!name) bad('Please enter your name.');
      if (!phone && !email) bad('Leave a phone number or an email so we can reach you.');
      if (email && !isEmail(email)) bad('That email address doesn\'t look right.');
      if (!address) bad('Missing the property address.');
      const measurements = cleanMeasurements({ lotSqft: b.lotSqft });
      const selections = cleanSelections({});
      const p = {
        id: newId(),
        userId: null,
        claimHash: newId(18),
        status: 'lead',
        address,
        lat: numIn(b.lat, -90, 90),
        lon: numIn(b.lon, -180, 180),
        lot: cleanRing(b.lot) || [],
        lotSource: b.lotSource === 'parcel' ? 'parcel' : 'estimate',
        measurements,
        selections,
        quote: computeQuote(await getPricing(), measurements, selections),
        finalMonthly: null,
        nextVisit: null,
        adminNotes: '',
        agreement: null,
        proposal: { name, phone, email, kind: b.kind === 'commercial' ? 'commercial' : 'residential', notes: str(b.notes, 1500), at: new Date().toISOString() },
        messages: [],
        createdAt: new Date().toISOString(),
      };
      await saveProperty(p);
      return json({ ok: true }, 201);
    }],

    // Reviews shown on the home page. Entered by the owner from real ones.
    ['PUT', '/api/admin/reviews', async (req) => {
      await requireAdmin(req);
      const b = await body(req);
      const reviews = (Array.isArray(b.reviews) ? b.reviews : []).slice(0, 12)
        .map((r) => ({ name: str(r?.name, 60), text: str(r?.text, 600), stars: Math.round(numIn(r?.stars, 1, 5, 5)), source: str(r?.source, 40) }))
        .filter((r) => r.name && r.text);
      await store.set('config/reviews', { reviews });
      return json({ reviews });
    }],

    // Save an estimate. Anonymous visitors get a claim token so the estimate
    // can be attached to their account when they sign up.
    ['POST', '/api/estimates', async (req) => {
      rateLimit(req, 'estimate', 20);
      const b = await body(req);
      const s = await session(req);
      const address = str(b.address, 160);
      const lot = cleanRing(b.lot);
      if (!address || !lot) bad('Missing address or lot outline.');
      const measurements = cleanMeasurements(b.measurements);
      const selections = cleanSelections(b.selections);
      const claimToken = newId(18);
      const now = new Date().toISOString();
      const p = {
        id: newId(),
        userId: s && s.role !== 'admin' ? s.uid : null,
        claimHash: claimToken,
        status: s && s.role !== 'admin' ? 'lead' : 'estimate',
        address,
        lat: numIn(b.lat, -90, 90),
        lon: numIn(b.lon, -180, 180),
        lot,
        lotSource: b.lotSource === 'parcel' ? 'parcel' : 'estimate',
        measurements,
        selections,
        quote: computeQuote(await getPricing(), measurements, selections),
        finalMonthly: null,
        nextVisit: null,
        adminNotes: '',
        agreement: null,
        messages: [],
        createdAt: now,
      };
      await saveProperty(p);
      return json({ property: publicProperty(p), claimToken }, 201);
    }],

    ['PUT', '/api/estimates/:id', async (req, url, { id }) => {
      rateLimit(req, 'estimate-update', 60);
      const b = await body(req);
      const p = (await getProperty(id)) || bad('Estimate not found.', 404);
      if (!canAccess(p, await session(req), str(b.claimToken, 80))) bad('Not allowed.', 403);
      // Once someone is a client their plan is set by the owner, not the estimator.
      if (p.status === 'client') bad('This property is on an active plan — message us to change it.', 409);
      if (b.lot) p.lot = cleanRing(b.lot) || p.lot;
      if (b.lotSource) p.lotSource = b.lotSource === 'parcel' ? 'parcel' : 'estimate';
      if (b.measurements) p.measurements = cleanMeasurements(b.measurements);
      if (b.selections) p.selections = cleanSelections(b.selections);
      p.quote = computeQuote(await getPricing(), p.measurements, p.selections);
      await saveProperty(p);
      return json({ property: publicProperty(p) });
    }],

    // ---------- accounts ----------
    ['POST', '/api/auth/signup', async (req) => {
      rateLimit(req, 'auth', 10);
      const b = await body(req);
      const email = str(b.email, 120).toLowerCase();
      const name = str(b.name, 80);
      const password = typeof b.password === 'string' ? b.password : '';
      if (!name) bad('Please enter your name.');
      if (!isEmail(email)) bad('Please enter a valid email address.');
      if (password.length < 8 || password.length > 200) bad('Choose a password of at least 8 characters.');
      if (env.ADMIN_EMAIL && email === env.ADMIN_EMAIL.toLowerCase()) bad('That email is already registered. Try signing in.', 409);
      const id = userIdFor(email);
      if (await store.get(`users/${id}`)) bad('That email is already registered. Try signing in.', 409);
      const user = { id, email, name, phone: str(b.phone, 30), passwordHash: await hashPassword(password), createdAt: new Date().toISOString() };
      await store.set(`users/${id}`, user);
      await attachEstimate(id, b.estimateId, str(b.claimToken, 80));
      return json({ user: { id, email, name, role: 'customer' } }, 201, { 'set-cookie': await sessionCookie(req, { uid: id, role: 'customer' }) });
    }],

    ['POST', '/api/auth/login', async (req) => {
      rateLimit(req, 'auth', 10);
      const b = await body(req);
      const email = str(b.email, 120).toLowerCase();
      const password = typeof b.password === 'string' ? b.password : '';
      if (security.isAdminEmail(email)) {
        const ip = clientIp(req);
        const locked = await security.lockedFor(ip);
        if (locked) bad(`Too many failed sign-ins. Try again in ${locked} minute${locked === 1 ? '' : 's'}.`, 429);
        if (!(await security.checkPassword(password))) {
          await security.recordFailure(ip);
          bad('Wrong email or password.', 401);
        }
        await security.recordSuccess(ip);
        if (await security.totpEnabled()) {
          return json({ needs2fa: true, ticket: createToken({ stage: '2fa', ip }, `${await getSecret()}:2fa`, 5 / 1440) });
        }
        return finishAdminSignIn(req, ip);
      }
      const user = isEmail(email) ? await store.get(`users/${userIdFor(email)}`) : null;
      if (!user || !(await verifyPassword(password, user.passwordHash))) bad('Wrong email or password.', 401);
      await attachEstimate(user.id, b.estimateId, str(b.claimToken, 80));
      return json({ user: { id: user.id, email: user.email, name: user.name, role: 'customer' } }, 200, { 'set-cookie': await sessionCookie(req, { uid: user.id, role: 'customer' }) });
    }],

    ['POST', '/api/auth/2fa', async (req) => {
      rateLimit(req, 'auth2fa', 10);
      const b = await body(req);
      const t = readToken(b.ticket, `${await getSecret()}:2fa`);
      if (!t || t.stage !== '2fa') bad('Your sign-in timed out. Enter your password again.', 401);
      const ip = clientIp(req);
      if (await security.lockedFor(ip)) bad('Too many failed attempts. Try again later.', 429);
      if (!(await security.totpCheck(b.code))) {
        await security.recordFailure(ip);
        bad('That code is not right.', 401);
      }
      return finishAdminSignIn(req, ip);
    }],
    // One-time owner setup: replace the temporary password with your own.
    ['POST', '/api/auth/setup', async (req) => {
      rateLimit(req, 'auth', 10);
      const b = await body(req);
      const t = readToken(b.ticket, `${await getSecret()}:setup`);
      if (!t || t.stage !== 'setup') bad('Setup timed out. Sign in with the temporary password again.', 401);
      if (!(await security.needsSetup())) bad('Your password is already set. Please sign in.', 409);
      const password = typeof b.password === 'string' ? b.password : '';
      if (password !== b.confirm) bad('The two passwords do not match.');
      try { await security.setPassword(password); } catch (err) { bad(err.message); }
      return adminLogin(req);
    }],
    // Owner password reset by emailed link. Always answers the same way so it
    // can't be used to discover the admin address.
    ['POST', '/api/auth/reset-request', async (req) => {
      rateLimit(req, 'reset', 3);
      const b = await body(req);
      const email = str(b.email, 120).toLowerCase();
      const mailer = createMailer(env);
      if (security.isAdminEmail(email) && mailer.configured) {
        const token = await security.createReset();
        const origin = env.SITE_URL || new URL(req.url).origin;
        const t = templates.passwordReset({ business: { name: 'Curb Appeal', email: env.ADMIN_EMAIL, website: origin, serviceAreas: 'Franklin, Brentwood and Nashville, Tennessee' }, link: `${origin}/admin/#/reset/${token}` });
        try { await mailer.send({ to: env.ADMIN_EMAIL, subject: t.subject, html: t.html, text: t.text }); } catch (err) { console.error('reset email failed', err); }
      }
      return json({ ok: true, emailConfigured: mailer.configured });
    }],
    ['POST', '/api/auth/reset', async (req) => {
      rateLimit(req, 'reset', 5);
      const b = await body(req);
      try { await security.useReset(String(b.token || ''), String(b.password || '')); } catch (err) { bad(err.message); }
      return json({ ok: true });
    }],
    ['POST', '/api/auth/logout', async (req) => json({ ok: true }, 200, { 'set-cookie': await sessionCookie(req, null) })],

    ['GET', '/api/me', async (req) => {
      const s = await session(req);
      if (!s) return json({ user: null });
      if (s.role === 'admin') return json({ user: { id: 'admin', name: 'Owner', role: 'admin' } });
      const user = await store.get(`users/${s.uid}`);
      if (!user) return json({ user: null });
      const properties = (await allProperties()).filter((p) => p.userId === s.uid).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      return json({ user: { id: user.id, email: user.email, name: user.name, phone: user.phone, role: 'customer' }, properties: properties.map(publicProperty) });
    }],

    // ---------- client dashboard ----------
    ['GET', '/api/properties/:id', async (req, url, { id }) => {
      const s = await requireUser(req);
      const p = (await getProperty(id)) || bad('Property not found.', 404);
      if (!canAccess(p, s)) bad('Not allowed.', 403);
      return json({ property: s.role === 'admin' ? p : publicProperty(p), visits: await visitsFor(id), planTasks: planTasks(p.selections) });
    }],

    ['POST', '/api/properties/:id/messages', async (req, url, { id }) => {
      rateLimit(req, 'message', 20);
      const s = await requireUser(req);
      const p = (await getProperty(id)) || bad('Property not found.', 404);
      if (!canAccess(p, s)) bad('Not allowed.', 403);
      const text = str((await body(req)).text, 1500);
      if (!text) bad('Write a message first.');
      p.messages = [...(p.messages || []), { id: newId(6), from: s.role === 'admin' ? 'team' : 'client', text, at: new Date().toISOString() }].slice(-200);
      await saveProperty(p);
      return json({ messages: p.messages }, 201);
    }],

    ['GET', '/api/photos/:id/:photoId', async (req, url, { id, photoId }) => {
      const s = await requireUser(req);
      const p = (await getProperty(id)) || bad('Not found.', 404);
      if (!canAccess(p, s) || !/^[A-Za-z0-9]{6,24}$/.test(photoId)) bad('Not allowed.', 403);
      const blob = (await store.getBlob(`photos/${id}/${photoId}`)) || bad('Not found.', 404);
      return new Response(blob.data, { headers: { 'content-type': blob.type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' } });
    }],

    // ---------- owner / admin ----------
    ['GET', '/api/admin/properties', async (req) => {
      await requireAdmin(req);
      const props = await allProperties();
      const users = new Map();
      await Promise.all([...new Set(props.map((p) => p.userId).filter(Boolean))].map(async (uid) => {
        const u = await store.get(`users/${uid}`);
        if (u) users.set(uid, { name: u.name, email: u.email, phone: u.phone });
      }));
      props.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      return json({ properties: props.map((p) => ({ ...publicProperty(p), adminNotes: p.adminNotes, contact: users.get(p.userId) || (p.inquiry ? { name: p.inquiry.name, email: p.inquiry.email, phone: p.inquiry.phone } : null) || (p.proposal ? { name: p.proposal.name, email: p.proposal.email, phone: p.proposal.phone } : null) })) });
    }],

    ['PATCH', '/api/admin/properties/:id', async (req, url, { id }) => {
      await requireAdmin(req);
      const b = await body(req);
      const p = (await getProperty(id)) || bad('Property not found.', 404);
      if (b.status !== undefined) p.status = STATUSES.includes(b.status) ? b.status : bad('Unknown status.');
      if (b.finalMonthly !== undefined) p.finalMonthly = b.finalMonthly === null || b.finalMonthly === '' ? null : Math.round(numIn(b.finalMonthly, 0, 100000));
      if (b.adminNotes !== undefined) p.adminNotes = str(b.adminNotes, 4000);
      if (b.nextVisit !== undefined) {
        const date = str(b.nextVisit?.date, 10);
        p.nextVisit = /^\d{4}-\d{2}-\d{2}$/.test(date) ? { date, note: str(b.nextVisit.note, 300) } : null;
      }
      if (b.measurements) p.measurements = cleanMeasurements({ ...b.measurements, edited: true });
      if (b.selections) p.selections = cleanSelections(b.selections);
      if (b.measurements || b.selections) p.quote = computeQuote(await getPricing(), p.measurements, p.selections);
      await saveProperty(p);
      return json({ property: p });
    }],

    ['DELETE', '/api/admin/properties/:id', async (req, url, { id }) => {
      await requireAdmin(req);
      const p = (await getProperty(id)) || bad('Property not found.', 404);
      for (const v of await visitsFor(id)) {
        for (const ph of v.photos || []) await store.delete(`photos/${id}/${ph.id}`);
        await store.delete(`visits/${id}/${v.id}`);
      }
      await store.delete(`properties/${p.id}`);
      return json({ ok: true });
    }],

    // Log a completed visit: multipart form with a "visit" JSON field and
    // any number of "photos" files (plus a parallel "tags" JSON array).
    ['POST', '/api/admin/properties/:id/visits', async (req, url, { id }) => {
      await requireAdmin(req);
      const p = (await getProperty(id)) || bad('Property not found.', 404);
      let form;
      try { form = await req.formData(); } catch { bad('Expected a form upload.'); }
      let v;
      let tags;
      try {
        v = JSON.parse(form.get('visit') || '{}');
        tags = JSON.parse(form.get('tags') || '[]');
      } catch { bad('Invalid visit data.'); }
      const date = str(v.date, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) bad('Pick the date of the visit.');
      const tasks = (Array.isArray(v.tasks) ? v.tasks : []).slice(0, 40).map((t) => ({ label: str(t?.label, 120), done: Boolean(t?.done), note: str(t?.note, 200) })).filter((t) => t.label);
      if (!tasks.length) bad('Add at least one task.');
      const files = form.getAll('photos').filter((f) => typeof f === 'object' && f.size > 0);
      if (files.length > MAX_PHOTOS_PER_VISIT) bad(`Up to ${MAX_PHOTOS_PER_VISIT} photos per visit.`);
      const photos = [];
      for (const [i, f] of files.entries()) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) bad('Photos must be JPEG, PNG or WebP.');
        if (f.size > MAX_PHOTO_BYTES) bad('Each photo must be under 4 MB.');
        const photoId = newId();
        await store.setBlob(`photos/${id}/${photoId}`, new Uint8Array(await f.arrayBuffer()), f.type);
        photos.push({ id: photoId, tag: ['before', 'after'].includes(tags[i]) ? tags[i] : '' });
      }
      const visit = {
        id: newId(),
        propertyId: id,
        date,
        minutes: Math.round(numIn(v.minutes, 0, 1440)),
        crew: str(v.crew, 80),
        tasks,
        notes: str(v.notes, 2000),
        photos,
        createdAt: new Date().toISOString(),
      };
      await store.set(`visits/${id}/${visit.id}`, visit);
      return json({ visit }, 201);
    }],

    ['DELETE', '/api/admin/properties/:id/visits/:visitId', async (req, url, { id, visitId }) => {
      await requireAdmin(req);
      if (!/^[A-Za-z0-9]{6,24}$/.test(id) || !/^[A-Za-z0-9]{6,24}$/.test(visitId)) bad('Not found.', 404);
      const v = (await store.get(`visits/${id}/${visitId}`)) || bad('Visit not found.', 404);
      for (const ph of v.photos || []) await store.delete(`photos/${id}/${ph.id}`);
      await store.delete(`visits/${id}/${visitId}`);
      return json({ ok: true });
    }],

    // ---------- annual agreement (e-signature) ----------
    ['GET', '/api/admin/agreement-terms', async (req) => {
      await requireAdmin(req);
      return json({ terms: (await store.get('config/agreement'))?.terms || DEFAULT_TERMS });
    }],

    ['PUT', '/api/admin/agreement-terms', async (req) => {
      await requireAdmin(req);
      const b = await body(req);
      const terms = b.reset ? DEFAULT_TERMS : str(b.terms, 12000);
      if (terms.length < 40) bad('The terms look too short to be an agreement.');
      await store.set('config/agreement', { terms });
      return json({ terms });
    }],

    // Owner sends the agreement. It is frozen at this moment: the price,
    // services and terms the client signs are exactly what is stored here.
    ['POST', '/api/admin/properties/:id/agreement', async (req, url, { id }) => {
      await requireAdmin(req);
      const b = await body(req);
      const p = (await getProperty(id)) || bad('Property not found.', 404);
      if (p.agreement?.status === 'signed') bad('This agreement is already signed.', 409);
      const user = p.userId ? await store.get(`users/${p.userId}`) : null;
      if (!user) bad('This property has no client account yet, so there is no one to sign.');
      if (!p.finalMonthly) bad('Set the confirmed monthly price first.');
      const startDate = str(b.startDate, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) bad('Pick the start date.');
      const doc = {
        clientName: user.name,
        address: p.address,
        monthly: p.finalMonthly,
        startDate,
        termMonths: 12,
        services: [p.quote.core, ...p.quote.addons].map((l) => ({ label: l.label, cadence: l.cadence })),
        tasks: planTasks(p.selections),
        terms: (await store.get('config/agreement'))?.terms || DEFAULT_TERMS,
      };
      const text = agreementText(doc);
      p.agreement = { ...doc, status: 'sent', sentAt: new Date().toISOString(), text, hash: crypto.createHash('sha256').update(text).digest('hex'), signature: null };
      if (['estimate', 'lead', 'contacted'].includes(p.status)) p.status = 'walkthrough';
      await saveProperty(p);
      return json({ property: p }, 201);
    }],

    ['DELETE', '/api/admin/properties/:id/agreement', async (req, url, { id }) => {
      await requireAdmin(req);
      const p = (await getProperty(id)) || bad('Property not found.', 404);
      if (p.agreement?.status === 'signed') bad('A signed agreement cannot be withdrawn. Keep it for your records.', 409);
      p.agreement = null;
      await saveProperty(p);
      return json({ property: p });
    }],

    // Client signs. Only the account that owns the property can sign, and
    // only the exact text they were shown (matched by fingerprint).
    ['POST', '/api/properties/:id/agreement/sign', async (req, url, { id }) => {
      rateLimit(req, 'sign', 10);
      const s = await requireUser(req);
      const b = await body(req);
      const p = (await getProperty(id)) || bad('Property not found.', 404);
      if (s.role === 'admin' || !p.userId || s.uid !== p.userId) bad('Only the client can sign this agreement.', 403);
      const a = p.agreement;
      if (!a) bad('There is no agreement to sign yet.', 404);
      if (a.status === 'signed') bad('This agreement is already signed.', 409);
      if (b.hash !== a.hash) bad('This agreement was updated. Please reload and read the current version.', 409);
      const name = str(b.name, 80);
      if (name.length < 3 || !/\s/.test(name)) bad('Type your full legal name to sign.');
      if (b.consent !== true) bad('Tick the box to agree to sign electronically.');
      const user = await store.get(`users/${s.uid}`);
      a.signature = {
        name,
        at: new Date().toISOString(),
        email: user?.email || '',
        ip: req.headers.get('x-nf-client-connection-ip') || req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '',
        userAgent: str(req.headers.get('user-agent'), 300),
      };
      a.status = 'signed';
      p.status = 'client';
      await saveProperty(p);
      return json({ property: publicProperty(p) });
    }],

    ['PUT', '/api/admin/pricing', async (req) => {
      await requireAdmin(req);
      const b = await body(req);
      const pricing = b.reset ? structuredClone(DEFAULT_PRICING) : mergePricing(b.pricing);
      await store.set('config/pricing', pricing);
      pricingCache = { at: Date.now(), value: pricing };
      return json({ pricing });
    }],
  ].map(([method, pattern, fn]) => {
    const names = [];
    const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, n) => (names.push(n), '([^/]+)'))}$`);
    return { method, re, names, fn };
  });

  // Admin sessions end after ADMIN_SESSION_HOURS of inactivity, not mid-work:
  // any successful portal request more than 10 minutes into a session renews it.
  async function renewAdminSession(req, url, res) {
    if (res.status >= 400 || !url.pathname.startsWith('/api/crm/')) return res;
    try {
      const s = await session(req);
      if (s?.role !== 'admin' || s.exp - Date.now() > ADMIN_SESSION_HOURS * 3600e3 - 10 * 60e3) return res;
      const { exp, ...data } = s;
      const out = new Response(res.body, res);
      out.headers.append('set-cookie', await sessionCookie(req, data));
      return out;
    } catch {
      return res;
    }
  }

  const crm = createCrm({ store, env, requireAdmin, getSecret, security, voiceClient: opts.voiceClient });

  async function handle(req) {
    const url = new URL(req.url);
    try {
      // Cookie-authenticated writes must come from our own pages.
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const origin = req.headers.get('origin');
        const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || url.host;
        if (origin && new URL(origin).host !== host) bad('Cross-site request blocked.', 403);
      }
      const fromCrm = await crm.handle(req, url);
      if (fromCrm) return renewAdminSession(req, url, fromCrm);
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = url.pathname.match(r.re);
        if (!m) continue;
        const params = Object.fromEntries(r.names.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
        return await r.fn(req, url, params);
      }
      return json({ error: 'Not found.' }, 404);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      if (err?.storage) return json({ error: err.message }, 503);
      console.error(err);
      return json({ error: 'Something went wrong on our end. Please try again.' }, 500);
    }
  }
  handle.crm = crm;
  return handle;
}
