// Owner (administrator) security: one account, no registration.
//
// - The password starts as ADMIN_PASSWORD from the environment. Once the owner
//   changes or resets it, a scrypt hash stored here takes over.
// - Failed sign-ins are counted in storage (not just in memory), per IP and
//   overall, so serverless restarts don't reset the count.
// - Optional TOTP two-factor (any authenticator app).
// - Admin sessions last 12 hours and carry a "session version"; changing the
//   password or pressing "sign out everywhere" bumps it and ends every session.

import crypto from 'node:crypto';
import { hashPassword, safeEqual, verifyPassword } from '../auth.js';

export const ADMIN_SESSION_HOURS = 12;
const STATE_KEY = 'security/admin';
const ATTEMPTS_KEY = 'security/attempts';
const IP_MAX = 8; // failures per IP per window
const GLOBAL_MAX = 25; // failures across all IPs per window
const WINDOW_MS = 15 * 60_000;
const LOCK_MS = 15 * 60_000;

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

async function update(store, key, fn, init) {
  for (let i = 0; i < 8; i++) {
    const { value, etag } = await store.getRev(key);
    const next = structuredClone(value || init());
    const out = fn(next);
    if ((await store.setIf(key, next, etag)).ok) return out;
    await new Promise((r) => setTimeout(r, 20 + Math.random() * 60));
  }
  throw new Error(`Could not save ${key}`);
}

const initState = () => ({ sessionVersion: 1, passwordHash: null, passwordChangedAt: null, totp: { enabled: false, secret: null, pending: null, lastStep: 0 }, resets: [] });

export function createSecurity(store, env) {
  let cache = { at: 0, value: null };
  const state = async (fresh = false) => {
    if (!fresh && cache.value && Date.now() - cache.at < 10_000) return cache.value;
    const v = (await store.get(STATE_KEY)) || initState();
    cache = { at: Date.now(), value: v };
    return v;
  };
  const save = async (fn) => {
    const out = await update(store, STATE_KEY, fn, initState);
    cache = { at: 0, value: null };
    return out;
  };

  const adminEmail = () => String(env.ADMIN_EMAIL || '').toLowerCase();
  // A password set in the portal belongs to the admin email it was set for.
  // Changing ADMIN_EMAIL therefore starts a fresh first-time setup: sign in
  // with the temporary ADMIN_PASSWORD, then choose a new password.
  const ownHash = (s) => (s.passwordHash && s.passwordEmail === adminEmail() ? s.passwordHash : null);

  return {
    state,
    ownHash,
    /** True while the owner is still on the temporary ADMIN_PASSWORD. */
    async needsSetup() {
      return !ownHash(await state(true));
    },
    isAdminEmail: (email) => Boolean(env.ADMIN_EMAIL) && String(email).toLowerCase() === env.ADMIN_EMAIL.toLowerCase(),

    async checkPassword(password) {
      const s = await state(true);
      const h = ownHash(s);
      if (h) return verifyPassword(password, h);
      return Boolean(env.ADMIN_PASSWORD) && safeEqual(password, env.ADMIN_PASSWORD);
    },

    /** Throws a message if sign-in is locked for this IP (or everywhere). */
    async lockedFor(ip) {
      const a = (await store.get(ATTEMPTS_KEY)) || {};
      const now = Date.now();
      const mine = a.ip?.[sha256(ip)];
      if (mine?.lockUntil > now || a.global?.lockUntil > now) {
        const until = Math.max(mine?.lockUntil || 0, a.global?.lockUntil || 0);
        return Math.ceil((until - now) / 60_000);
      }
      return 0;
    },
    async recordFailure(ip) {
      await update(store, ATTEMPTS_KEY, (a) => {
        const now = Date.now();
        a.ip ||= {};
        for (const [k, v] of Object.entries(a.ip)) if (now - v.first > WINDOW_MS && !(v.lockUntil > now)) delete a.ip[k];
        const k = sha256(ip);
        const bump = (v) => {
          if (!v || now - v.first > WINDOW_MS) v = { count: 0, first: now };
          v.count++;
          return v;
        };
        a.ip[k] = bump(a.ip[k]);
        if (a.ip[k].count >= IP_MAX) a.ip[k].lockUntil = now + LOCK_MS;
        a.global = bump(a.global);
        if (a.global.count >= GLOBAL_MAX) a.global.lockUntil = now + LOCK_MS;
      }, () => ({}));
    },
    async recordSuccess(ip) {
      await update(store, ATTEMPTS_KEY, (a) => { if (a.ip) delete a.ip[sha256(ip)]; }, () => ({}));
    },

    async sessionVersion() {
      return (await state()).sessionVersion;
    },
    async endAllSessions() {
      await save((s) => { s.sessionVersion++; });
    },
    async setPassword(next) {
      if (typeof next !== 'string' || next.length < 12) throw new Error('Use at least 12 characters.');
      if (env.ADMIN_PASSWORD && next === env.ADMIN_PASSWORD) throw new Error('Choose a password different from the temporary one.');
      const hash = await hashPassword(next);
      await save((s) => {
        s.passwordHash = hash;
        s.passwordEmail = adminEmail();
        s.passwordChangedAt = new Date().toISOString();
        s.sessionVersion++;
      });
    },

    // ----- password reset by emailed link -----
    async createReset() {
      const token = crypto.randomBytes(32).toString('base64url');
      await save((s) => {
        const now = Date.now();
        s.resets = (s.resets || []).filter((r) => r.exp > now && !r.used).slice(-4);
        s.resets.push({ hash: sha256(token), exp: now + 30 * 60_000, used: false });
      });
      return token;
    },
    async useReset(token, next) {
      if (typeof next !== 'string' || next.length < 12) throw new Error('Use at least 12 characters.');
      if (env.ADMIN_PASSWORD && next === env.ADMIN_PASSWORD) throw new Error('Choose a password different from the temporary one.');
      const hash = await hashPassword(next);
      const ok = await save((s) => {
        const r = (s.resets || []).find((x) => x.hash === sha256(token) && !x.used && x.exp > Date.now());
        if (!r) return false;
        r.used = true;
        s.passwordHash = hash;
        s.passwordEmail = adminEmail();
        s.passwordChangedAt = new Date().toISOString();
        s.sessionVersion++;
        return true;
      });
      if (!ok) throw new Error('This reset link has expired or was already used.');
    },

    // ----- TOTP two-factor -----
    async totpEnabled() {
      return Boolean((await state()).totp?.enabled);
    },
    async totpBegin(label) {
      const secret = base32(crypto.randomBytes(20));
      await save((s) => { s.totp.pending = secret; });
      const issuer = 'Curb Appeal Admin';
      return { secret, uri: `otpauth://totp/${encodeURIComponent(`${issuer}:${label}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30` };
    },
    async totpEnable(code) {
      const s = await state(true);
      if (!s.totp?.pending) throw new Error('Start two-factor setup first.');
      const step = verifyTotp(s.totp.pending, code);
      if (!step) throw new Error('That code did not match. Check the time on your phone and try again.');
      await save((x) => { x.totp = { enabled: true, secret: x.totp.pending, pending: null, lastStep: step }; x.sessionVersion++; });
    },
    async totpDisable(code) {
      if (!(await this.totpCheck(code))) throw new Error('That code did not match.');
      await save((x) => { x.totp = { enabled: false, secret: null, pending: null, lastStep: 0 }; });
    },
    /** Verifies a code and refuses to accept the same code twice. */
    async totpCheck(code) {
      const s = await state(true);
      if (!s.totp?.enabled) return false;
      const step = verifyTotp(s.totp.secret, code);
      if (!step || step <= (s.totp.lastStep || 0)) return false;
      return save((x) => {
        if (step <= (x.totp.lastStep || 0)) return false;
        x.totp.lastStep = step;
        return true;
      });
    },
  };
}

// ----- RFC 4648 base32 and RFC 6238 TOTP (SHA-1, 6 digits, 30 s) -----
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHA[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHA[(value << (5 - bits)) & 31];
  return out;
}
function unbase32(s) {
  const clean = String(s).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of clean) {
    value = (value << 5) | ALPHA.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}
export function totpAt(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', unbase32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}
/** Returns the matching time step (allowing one step of clock drift), or 0. */
export function verifyTotp(secret, code, now = Date.now()) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c) || !secret) return 0;
  const step = Math.floor(now / 30_000);
  for (const d of [0, -1, 1]) {
    if (crypto.timingSafeEqual(Buffer.from(totpAt(secret, step + d)), Buffer.from(c))) return step + d;
  }
  return 0;
}
