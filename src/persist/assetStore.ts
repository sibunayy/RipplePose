import { del, get, set } from 'idb-keyval';
import type { SceneDoc } from '../doc/types';
import type { ImportedModelFormat } from '../import/types';

export const ASSET_KEY_PREFIX = 'ripplepose:asset:';
export const ASSET_INDEX_KEY = 'ripplepose:assets:index:v1';

const READ_TIMEOUT_MS = 3000;
const WRITE_TIMEOUT_MS = 5000;
const MAX_CACHE_ENTRIES = 24;

export interface AssetMeta {
  assetId: string;
  format: ImportedModelFormat | 'rwgt';
  filename: string;
  byteLength: number;
  createdAt: number;
}

const assetKey = (assetId: string) => `${ASSET_KEY_PREFIX}${assetId}`;

/** In-memory LRU cache (insertion-ordered Map; most recently used at the end). */
const memoryCache = new Map<string, Uint8Array>();

function cacheGet(assetId: string): Uint8Array | undefined {
  const hit = memoryCache.get(assetId);
  if (!hit) return undefined;
  memoryCache.delete(assetId);
  memoryCache.set(assetId, hit);
  return hit;
}

function cacheSet(assetId: string, bytes: Uint8Array): void {
  if (memoryCache.has(assetId)) {
    memoryCache.delete(assetId);
  } else if (memoryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey !== undefined) memoryCache.delete(oldestKey);
  }
  memoryCache.set(assetId, bytes);
}

export function clearAssetCache(): void {
  memoryCache.clear();
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} timed out`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

async function safeGet<T = unknown>(key: string, what: string): Promise<T | undefined> {
  try {
    return await withTimeout(get<T>(key), READ_TIMEOUT_MS, what);
  } catch (e) {
    console.warn(`${what} failed`, e);
    return undefined;
  }
}

async function safeSet(key: string, value: unknown, what: string): Promise<boolean> {
  try {
    await withTimeout(set(key, value), WRITE_TIMEOUT_MS, what);
    return true;
  } catch (e) {
    console.warn(`${what} failed`, e);
    return false;
  }
}

async function safeDel(key: string, what: string): Promise<void> {
  try {
    await withTimeout(del(key), WRITE_TIMEOUT_MS, what);
  } catch (e) {
    console.warn(`${what} failed`, e);
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const VALID_FORMATS = new Set<string>(['glb', 'gltf', 'vrm', 'fbx', 'obj', 'dae', 'zip', 'rwgt']);

function toAssetMeta(raw: unknown): AssetMeta | undefined {
  if (!isRecord(raw)) return undefined;
  const { assetId, format, filename, byteLength, createdAt } = raw;
  if (typeof assetId !== 'string' || !assetId) return undefined;
  if (typeof format !== 'string' || !VALID_FORMATS.has(format)) return undefined;
  if (typeof filename !== 'string' || !filename) return undefined;
  if (typeof byteLength !== 'number' || !Number.isFinite(byteLength) || byteLength < 0) return undefined;
  if (typeof createdAt !== 'number' || !Number.isFinite(createdAt)) return undefined;
  return {
    assetId,
    format: format as ImportedModelFormat | 'rwgt',
    filename,
    byteLength,
    createdAt,
  };
}

/** Deterministic 64-bit FNV-1a fallback when `crypto.subtle` is unavailable (e.g. insecure HTTP). */
function fallbackHashHex16(bytes: Uint8Array): string {
  let h1 = 0xcbf29ce484222325n;
  let h2 = 0x84222325cbf29ce4n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < bytes.length; i += 1) {
    const b = BigInt(bytes[i]!);
    h1 = ((h1 ^ b) * prime) & mask;
    h2 = ((h2 ^ (b ^ 0xa5n)) * prime) & mask;
  }
  const mixed = (h1 ^ (h2 << 13n) ^ (h2 >> 7n)) & mask;
  return mixed.toString(16).padStart(16, '0').slice(0, 16);
}

/**
 * Computes a content-addressed asset ID (`${prefix}-${first16Hex}`) using SHA-256
 * when `crypto.subtle` is available, or a deterministic 64-bit FNV-1a fallback otherwise.
 */
export async function computeAssetId(prefix: 'ast' | 'wgt', bytes: Uint8Array): Promise<string> {
  try {
    const subtle = typeof globalThis.crypto !== 'undefined' ? globalThis.crypto.subtle : undefined;
    if (subtle && typeof subtle.digest === 'function') {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const digest = await subtle.digest('SHA-256', copy.buffer);
      const hex = Array.from(new Uint8Array(digest).subarray(0, 8))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return `${prefix}-${hex}`;
    }
  } catch {
    // Fall back to pure-JS deterministic hash below.
  }
  return `${prefix}-${fallbackHashHex16(bytes)}`;
}

let indexLock: Promise<void> = Promise.resolve();

function withIndexLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = indexLock.then(fn, fn);
  indexLock = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function readIndex(): Promise<AssetMeta[]> {
  const raw = await safeGet<unknown>(ASSET_INDEX_KEY, 'Loading asset index');
  if (!Array.isArray(raw)) return [];
  return raw.map(toAssetMeta).filter((m): m is AssetMeta => m !== undefined);
}

export async function listAssets(): Promise<AssetMeta[]> {
  return readIndex();
}

export async function saveAssetBlob(params: {
  bytes: Uint8Array;
  format: ImportedModelFormat | 'rwgt';
  filename: string;
  assetId?: string;
}): Promise<AssetMeta> {
  const prefix = params.format === 'rwgt' ? 'wgt' : 'ast';
  const assetId = params.assetId ?? (await computeAssetId(prefix, params.bytes));

  return withIndexLock(async () => {
    const index = await readIndex();
    const existing = index.find((m) => m.assetId === assetId);

    if (!params.assetId && existing) {
      const cached = cacheGet(assetId);
      const stored = cached ?? (await safeGet<unknown>(assetKey(assetId), 'Checking existing asset'));
      if (stored instanceof Uint8Array || stored instanceof ArrayBuffer) {
        if (!cached) {
          const u8 = stored instanceof Uint8Array ? stored : new Uint8Array(stored);
          cacheSet(assetId, u8);
        }
        return existing;
      }
    }

    const copy = new Uint8Array(params.bytes.byteLength);
    copy.set(params.bytes);
    cacheSet(assetId, copy);

    const meta: AssetMeta = {
      assetId,
      format: params.format,
      filename: params.filename,
      byteLength: copy.byteLength,
      createdAt: existing?.createdAt ?? Date.now(),
    };

    const savedBlob = await safeSet(assetKey(assetId), copy, 'Saving asset blob');
    if (!savedBlob) {
      return meta;
    }

    const nextIndex = [meta, ...index.filter((m) => m.assetId !== assetId)];
    await safeSet(ASSET_INDEX_KEY, nextIndex, 'Saving asset index');

    return meta;
  });
}

export async function loadAssetBlob(assetId: string): Promise<Uint8Array | null> {
  const cached = cacheGet(assetId);
  if (cached) return cached;

  const raw = await safeGet<unknown>(assetKey(assetId), 'Loading asset blob');
  if (raw instanceof Uint8Array) {
    cacheSet(assetId, raw);
    return raw;
  }
  if (raw instanceof ArrayBuffer) {
    const u8 = new Uint8Array(raw);
    cacheSet(assetId, u8);
    return u8;
  }
  return null;
}

export async function deleteAssetBlob(assetId: string): Promise<void> {
  return withIndexLock(async () => {
    memoryCache.delete(assetId);
    await safeDel(assetKey(assetId), 'Deleting asset blob');
    const index = await readIndex();
    const nextIndex = index.filter((m) => m.assetId !== assetId);
    if (nextIndex.length !== index.length) {
      await safeSet(ASSET_INDEX_KEY, nextIndex, 'Updating asset index');
    }
  });
}

export function collectReferencedAssetIds(doc: SceneDoc): Array<{ assetId: string; ext: string }> {
  const seen = new Set<string>();
  const out: Array<{ assetId: string; ext: string }> = [];

  const add = (assetId: string | undefined, ext: string) => {
    if (!assetId || seen.has(assetId)) return;
    seen.add(assetId);
    out.push({ assetId, ext });
  };

  for (const obj of Object.values(doc.objects)) {
    if (obj.kind === 'character' && obj.customAsset) {
      add(obj.customAsset.assetId, obj.customAsset.format);
      if (obj.customAsset.weightsAssetId) {
        add(obj.customAsset.weightsAssetId, 'rwgt');
      }
    } else if (obj.kind === 'prop' && obj.customAsset) {
      add(obj.customAsset.assetId, obj.customAsset.format);
    }
  }

  return out;
}

export async function pruneUnusedAssets(keepIds: Set<string>): Promise<number> {
  return withIndexLock(async () => {
    const index = await readIndex();
    const toRemove = index.filter((m) => !keepIds.has(m.assetId));
    if (toRemove.length === 0) return 0;

    for (const m of toRemove) {
      memoryCache.delete(m.assetId);
    }

    await Promise.all(toRemove.map((m) => safeDel(assetKey(m.assetId), 'Pruning unused asset')));
    const kept = index.filter((m) => keepIds.has(m.assetId));
    await safeSet(ASSET_INDEX_KEY, kept, 'Updating asset index after prune');

    return toRemove.length;
  });
}
