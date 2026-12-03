/*
 * Fetches files of the runtime MakeHuman pack (public/mh, written by scripts/mh-pack/install.ts)
 * through Cache Storage, so every file fetched once keeps working offline.
 *
 * Each URL carries the file's own sha256 (`?v=`), so a cached copy is never stale: a new pack has
 * new URLs. The pack manifest itself is fetched network-first and falls back to its cached copy.
 * Gzipped files are inflated here (DecompressionStream), whatever the server's Content-Encoding.
 *
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE).
 */

export interface RuntimeManifest {
  schema: 1;
  /** sha256 of the whole runtime pack listing; names the cache */
  packId: string;
  /** path -> sha256 */
  files: Record<string, string>;
  /** files to fetch before the first body is shown (the neutral body's targets included) */
  precache: string[];
}

export const MH_CACHE_PREFIX = 'ripplepose-mh-';
const MANIFEST_KEY = 'https://ripplepose.invalid/mh/manifest.json';

const hasCaches = (): boolean => typeof caches !== 'undefined';

async function inflateIfGzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf; // already inflated (server Content-Encoding)
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export class PackLoader {
  private manifest: RuntimeManifest | null = null;
  private cache: Cache | null = null;
  bytesFetched = 0;

  constructor(readonly baseUrl: string) {}

  async init(): Promise<RuntimeManifest> {
    const url = `${this.baseUrl}manifest.json`;
    let manifest: RuntimeManifest | null = null;
    try {
      const r = await fetch(url, { cache: 'no-cache' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const text = await r.text();
      manifest = JSON.parse(text) as RuntimeManifest;
      if (hasCaches()) {
        const meta = await caches.open(`${MH_CACHE_PREFIX}meta`);
        await meta.put(MANIFEST_KEY, new Response(text, { headers: { 'content-type': 'application/json' } }));
      }
    } catch (err) {
      if (hasCaches()) {
        const hit = await (await caches.open(`${MH_CACHE_PREFIX}meta`)).match(MANIFEST_KEY);
        if (hit) manifest = (await hit.json()) as RuntimeManifest;
      }
      if (!manifest) throw new Error(`MakeHuman pack manifest could not be loaded (${String(err)})`);
    }
    this.manifest = manifest;
    if (hasCaches()) {
      const name = `${MH_CACHE_PREFIX}${manifest.packId.slice(0, 16)}`;
      this.cache = await caches.open(name);
      // drop caches of older packs
      for (const key of await caches.keys()) {
        if (key.startsWith(MH_CACHE_PREFIX) && key !== name && key !== `${MH_CACHE_PREFIX}meta`) void caches.delete(key);
      }
    }
    return manifest;
  }

  has(path: string): boolean {
    return !!this.manifest?.files[path];
  }

  /** The file's bytes (inflated if gzipped). */
  async get(path: string): Promise<ArrayBuffer> {
    const m = this.manifest;
    if (!m) throw new Error('PackLoader.init() first');
    const sha = m.files[path];
    if (!sha) throw new Error(`MakeHuman pack has no ${path}`);
    const url = `${this.baseUrl}${path}?v=${sha.slice(0, 16)}`;
    let res = this.cache ? await this.cache.match(url) : undefined;
    if (!res) {
      const net = await fetch(url);
      if (!net.ok) throw new Error(`${path}: HTTP ${net.status}`);
      if (this.cache) await this.cache.put(url, net.clone()).catch(() => {});
      res = net;
      const buf = await res.arrayBuffer();
      this.bytesFetched += buf.byteLength;
      return inflateIfGzip(buf);
    }
    return inflateIfGzip(await res.arrayBuffer());
  }

  async json<T>(path: string): Promise<T> {
    return JSON.parse(new TextDecoder().decode(await this.get(path))) as T;
  }
}
