// Tiny key-value storage with two interchangeable backends:
//   - files on disk   (local development, or any host with a persistent disk)
//   - Netlify Blobs   (when deployed on Netlify)
// Keys look like "properties/abc123". Values are JSON, or raw bytes for photos.
//
// getRev / setIf give compare-and-swap writes: setIf only writes when the
// stored value still has the etag that was read (null = must not exist yet),
// so two writers can never silently overwrite each other.

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const safeKey = (key) => {
  if (!/^[a-zA-Z0-9_\-/]+$/.test(key) || key.includes('//')) throw new Error(`Bad storage key: ${key}`);
  return key;
};

const sha = (t) => crypto.createHash('sha1').update(t).digest('hex');

export function fileStore(dir) {
  const locks = new Map();
  const file = (key, ext) => path.join(dir, `${safeKey(key)}${ext}`);
  const write = async (p, data) => {
    await fs.mkdir(path.dirname(p), { recursive: true });
    const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, data);
    await fs.rename(tmp, p); // atomic replace
  };
  const read = (p, enc) => fs.readFile(p, enc).catch((e) => (e.code === 'ENOENT' ? null : Promise.reject(e)));
  return {
    async get(key) {
      const text = await read(file(key, '.json'), 'utf8');
      return text === null ? null : JSON.parse(text);
    },
    set: (key, value) => write(file(key, '.json'), JSON.stringify(value, null, 1)),
    async delete(key) {
      await fs.rm(file(key, '.json'), { force: true });
      await fs.rm(file(key, '.bin'), { force: true });
    },
    async list(prefix) {
      const base = path.join(dir, safeKey(prefix));
      const names = await fs.readdir(base).catch(() => []);
      return names.filter((n) => n.endsWith('.json')).map((n) => `${prefix}${prefix.endsWith('/') ? '' : '/'}${n.slice(0, -5)}`);
    },
    async getRev(key) {
      const text = await read(file(key, '.json'), 'utf8');
      return text === null ? { value: null, etag: null } : { value: JSON.parse(text), etag: sha(text) };
    },
    setIf(key, value, etag) {
      // One writer per key at a time inside this process; the etag check
      // covers everything else.
      const run = async () => {
        const text = await read(file(key, '.json'), 'utf8');
        if ((text === null ? null : sha(text)) !== etag) return { ok: false };
        const out = JSON.stringify(value);
        await write(file(key, '.json'), out);
        return { ok: true, etag: sha(out) };
      };
      const prev = locks.get(key) || Promise.resolve();
      const next = prev.then(run, run);
      locks.set(key, next.catch(() => {}));
      return next;
    },
    async getBlob(key) {
      const [data, meta] = await Promise.all([read(file(key, '.bin')), this.get(key)]);
      return data ? { data, type: meta?.type || 'application/octet-stream' } : null;
    },
    async setBlob(key, data, type) {
      await write(file(key, '.bin'), data);
      await this.set(key, { type });
    },
  };
}

// Blob storage occasionally fails a single request. Try up to three times.
export async function retry(fn) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 120 * (attempt + 1)));
    }
  }
  // Never pass a storage failure through with the storage service's own status:
  // a 401 from Blobs would look like "your session ended" and sign the owner out.
  console.error('storage error', lastError);
  throw Object.assign(new Error('Storage is temporarily unavailable. Please try again in a moment; you are still signed in.'), { status: 503, storage: true, cause: lastError });
}

export async function netlifyStore() {
  const { getStore } = await import('@netlify/blobs');
  // Netlify gives every request its own short-lived Blobs access token. A warm
  // function instance serves many requests, so the store must be opened per
  // operation (cheap: it only reads the current request's context). Keeping
  // one store for the life of the instance reused the first token after it
  // expired, which broke sign-in and ended admin sessions ("Token expired").
  const s = () => getStore({ name: 'curb-appeal', consistency: 'strong' });
  const store = {
    get: (...a) => s().get(...a),
    getWithMetadata: (...a) => s().getWithMetadata(...a),
    setJSON: (...a) => s().setJSON(...a),
    set: (...a) => s().set(...a),
    delete: (...a) => s().delete(...a),
    list: (...a) => s().list(...a),
  };
  return {
    get: (key) => retry(() => store.get(safeKey(key), { type: 'json' })),
    async getRev(key) {
      const res = await retry(() => store.getWithMetadata(safeKey(key), { type: 'json' }));
      return res ? { value: res.data, etag: res.etag } : { value: null, etag: null };
    },
    async setIf(key, value, etag) {
      const res = await retry(() => store.setJSON(safeKey(key), value, etag ? { onlyIfMatch: etag } : { onlyIfNew: true }));
      return res.modified ? { ok: true, etag: res.etag } : { ok: false };
    },
    set: (key, value) => retry(() => store.setJSON(safeKey(key), value)),
    delete: (key) => retry(() => store.delete(safeKey(key))),
    async list(prefix) {
      const { blobs } = await retry(() => store.list({ prefix: safeKey(prefix) }));
      return blobs.map((b) => b.key);
    },
    async getBlob(key) {
      const res = await retry(() => store.getWithMetadata(`bin/${safeKey(key)}`, { type: 'arrayBuffer' }));
      return res ? { data: new Uint8Array(res.data), type: res.metadata?.type || 'application/octet-stream' } : null;
    },
    setBlob: (key, data, type) => retry(() => store.set(`bin/${safeKey(key)}`, data, { metadata: { type } })),
  };
}
