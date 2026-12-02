import type { Zippable } from 'fflate';
import { CURRENT_SCHEMA, parseSceneDoc } from '../doc/schema';
import type { SceneDoc } from '../doc/types';

export const RIPPLEPOSE_EXT = '.ripplepose';
export const RIPPLEPOSE_MIME = 'application/x-ripplepose+zip';
export const MAX_PROJECT_FILE_BYTES = 100 * 1024 * 1024;
export const MAX_SCENE_JSON_BYTES = 16 * 1024 * 1024;
export const MAX_ARCHIVE_ENTRIES = 200;
export const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
export const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;
const MAX_PROJECT_NAME = 60;

export interface RipplePoseManifest {
  format: 'ripplepose';
  formatVersion: 1;
  schemaVersion: number;
  appVersion: string;
  projectName: string;
  createdAt: number;
  updatedAt: number;
  assets: string[];
}

export interface PackProjectFileParams {
  doc: SceneDoc;
  projectName: string;
  thumbnailDataUrl?: string | null;
  createdAt?: number;
  updatedAt?: number;
  assets?: Record<string, Uint8Array>;
}

export type UnpackProjectResult =
  | {
      ok: true;
      doc: SceneDoc;
      manifest: RipplePoseManifest;
      thumbnailDataUrl: string | null;
      assets: Record<string, Uint8Array>;
    }
  | { ok: false; reason: string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isUnsafePath(path: string): boolean {
  if (!path || path.startsWith('/') || path.includes('\\') || path.includes('\0')) return true;
  return path.split('/').some((seg) => seg === '..');
}

function sanitiseName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Untitled Scene';
  const trimmed = raw.trim().slice(0, MAX_PROJECT_NAME);
  return trimmed.length > 0 ? trimmed : 'Untitled Scene';
}

function decodeBase64DataUrl(dataUrl: string | null | undefined): Uint8Array | null {
  if (typeof dataUrl !== 'string') return null;
  const match = /^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/.exec(dataUrl.trim());
  if (!match) return null;
  try {
    const bin = atob(match[1]);
    if (bin.length === 0 || bin.length > MAX_THUMBNAIL_BYTES) return null;
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function encodeBase64Png(bytes: Uint8Array): string | null {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_THUMBNAIL_BYTES) return null;
  try {
    const CHUNK = 0x8000;
    let bin = '';
    for (let i = 0; i < bytes.length; i += CHUNK) {
      const slice = bytes.subarray(i, i + CHUNK);
      bin += String.fromCharCode(...slice);
    }
    return `data:image/png;base64,${btoa(bin)}`;
  } catch {
    return null;
  }
}

export async function packProjectFile(params: PackProjectFileParams): Promise<Blob> {
  const { zipSync, strToU8 } = await import('fflate');
  const now = Date.now();
  const createdAt = typeof params.createdAt === 'number' && Number.isFinite(params.createdAt) ? params.createdAt : now;
  const updatedAt = typeof params.updatedAt === 'number' && Number.isFinite(params.updatedAt) ? params.updatedAt : now;
  const projectName = sanitiseName(params.projectName);

  const assetNames: string[] = [];
  const entries: Zippable = {};

  if (params.assets) {
    for (const [rawKey, data] of Object.entries(params.assets)) {
      if (!(data instanceof Uint8Array)) continue;
      const stripped = rawKey.replace(/^\/+/, '').replace(/^assets\//, '');
      if (!stripped || stripped === '.keep' || isUnsafePath(stripped)) continue;
      const entryPath = `assets/${stripped}`;
      const lower = stripped.toLowerCase();
      const level = lower.endsWith('.glb') || lower.endsWith('.vrm') ? 0 : 6;
      entries[entryPath] = [data, { level }];
      assetNames.push(stripped);
    }
  }

  if (assetNames.length === 0) {
    entries['assets/.keep'] = [new Uint8Array(0), { level: 0 }];
  }

  const thumbBytes = decodeBase64DataUrl(params.thumbnailDataUrl);
  if (thumbBytes) {
    entries['thumbnail.png'] = [thumbBytes, { level: 0 }];
  }

  const manifest: RipplePoseManifest = {
    format: 'ripplepose',
    formatVersion: 1,
    schemaVersion: CURRENT_SCHEMA,
    appVersion: '0.0.0',
    projectName,
    createdAt,
    updatedAt,
    assets: assetNames,
  };

  entries['manifest.json'] = [strToU8(JSON.stringify(manifest, null, 2)), { level: 6 }];
  entries['scene.json'] = [strToU8(JSON.stringify(params.doc)), { level: 6 }];

  const zipped = zipSync(entries);
  return new Blob([zipped as Uint8Array<ArrayBuffer>], { type: RIPPLEPOSE_MIME });
}

export async function unpackProjectFile(input: Blob | ArrayBuffer | Uint8Array): Promise<UnpackProjectResult> {
  try {
    let bytes: Uint8Array;
    if (input instanceof Uint8Array) {
      bytes = input;
    } else if (input instanceof ArrayBuffer) {
      bytes = new Uint8Array(input);
    } else if (input && typeof (input as Blob).arrayBuffer === 'function') {
      const blob = input as Blob;
      if (blob.size > MAX_PROJECT_FILE_BYTES) {
        return { ok: false, reason: 'Project file is too large (max 100 MB).' };
      }
      bytes = new Uint8Array(await blob.arrayBuffer());
    } else {
      return { ok: false, reason: 'Unsupported project file input.' };
    }

    if (bytes.byteLength === 0) {
      return { ok: false, reason: 'Project file is empty.' };
    }
    if (bytes.byteLength > MAX_PROJECT_FILE_BYTES) {
      return { ok: false, reason: 'Project file is too large (max 100 MB).' };
    }

    const { unzipSync, strFromU8 } = await import('fflate');
    let rejectionReason: string | null = null;
    let entryCount = 0;
    let totalUncompressed = 0;
    let files: Record<string, Uint8Array>;
    try {
      files = unzipSync(bytes, {
        filter(file) {
          entryCount += 1;
          if (entryCount > MAX_ARCHIVE_ENTRIES) {
            rejectionReason ??= 'Project file contains too many entries.';
            return false;
          }
          if (isUnsafePath(file.name)) {
            rejectionReason ??= 'Project file contains an unsafe path.';
            return false;
          }
          totalUncompressed += file.originalSize;
          if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
            rejectionReason ??= 'Project file expands to more than the allowed size (max 200 MB).';
            return false;
          }
          return true;
        },
      });
    } catch {
      return { ok: false, reason: 'Not a valid .ripplepose project file.' };
    }

    if (rejectionReason) {
      return { ok: false, reason: rejectionReason };
    }

    const keys = Object.keys(files);
    if (keys.length > MAX_ARCHIVE_ENTRIES) {
      return { ok: false, reason: 'Project file contains too many entries.' };
    }

    for (const key of keys) {
      if (isUnsafePath(key)) {
        return { ok: false, reason: 'Project file contains an unsafe path.' };
      }
    }

    const sceneBytes = files['scene.json'];
    if (!sceneBytes) {
      return { ok: false, reason: 'Project file is missing scene data.' };
    }
    if (sceneBytes.byteLength > MAX_SCENE_JSON_BYTES) {
      return { ok: false, reason: 'Scene data in project file is too large.' };
    }

    let rawScene: unknown;
    try {
      rawScene = JSON.parse(strFromU8(sceneBytes));
    } catch {
      return { ok: false, reason: 'Scene data in project file is damaged.' };
    }

    const parsedDoc = parseSceneDoc(rawScene);
    if (!parsedDoc.ok) {
      return { ok: false, reason: `Scene data in project file is invalid (${parsedDoc.reason}).` };
    }

    const now = Date.now();
    let manifest: RipplePoseManifest = {
      format: 'ripplepose',
      formatVersion: 1,
      schemaVersion: CURRENT_SCHEMA,
      appVersion: '0.0.0',
      projectName: 'Untitled Scene',
      createdAt: now,
      updatedAt: now,
      assets: [],
    };

    const manifestBytes = files['manifest.json'];
    if (manifestBytes) {
      if (manifestBytes.byteLength > MAX_SCENE_JSON_BYTES) {
        return { ok: false, reason: 'Manifest in project file is too large.' };
      }
      let rawManifest: unknown;
      try {
        rawManifest = JSON.parse(strFromU8(manifestBytes));
      } catch {
        return { ok: false, reason: 'Manifest in project file is damaged.' };
      }
      if (!isRecord(rawManifest) || rawManifest.format !== 'ripplepose' || rawManifest.formatVersion !== 1) {
        return { ok: false, reason: 'Unsupported project file format.' };
      }
      if (typeof rawManifest.schemaVersion === 'number' && rawManifest.schemaVersion > CURRENT_SCHEMA) {
        return { ok: false, reason: 'This project was saved by a newer version of RipplePose' };
      }
      manifest = {
        format: 'ripplepose',
        formatVersion: 1,
        schemaVersion: CURRENT_SCHEMA,
        appVersion: typeof rawManifest.appVersion === 'string' ? rawManifest.appVersion : '0.0.0',
        projectName: sanitiseName(rawManifest.projectName),
        createdAt:
          typeof rawManifest.createdAt === 'number' && Number.isFinite(rawManifest.createdAt)
            ? rawManifest.createdAt
            : now,
        updatedAt:
          typeof rawManifest.updatedAt === 'number' && Number.isFinite(rawManifest.updatedAt)
            ? rawManifest.updatedAt
            : now,
        assets: Array.isArray(rawManifest.assets)
          ? rawManifest.assets.filter((a): a is string => typeof a === 'string' && !isUnsafePath(a))
          : [],
      };
    }

    const thumbBytes = files['thumbnail.png'];
    const thumbnailDataUrl = thumbBytes ? encodeBase64Png(thumbBytes) : null;

    const assets: Record<string, Uint8Array> = {};
    for (const key of keys) {
      if (!key.startsWith('assets/') || key === 'assets/.keep' || key.endsWith('/')) continue;
      const rel = key.slice('assets/'.length);
      if (rel) assets[rel] = files[key];
    }

    return {
      ok: true,
      doc: parsedDoc.doc,
      manifest,
      thumbnailDataUrl,
      assets,
    };
  } catch {
    return { ok: false, reason: 'Could not read project file — the file may be damaged.' };
  }
}
