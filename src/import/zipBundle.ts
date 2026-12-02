import * as THREE from 'three';
import { detectModelFormat, type ImportedModelFormat } from './types';

export const MAX_ZIP_ENTRIES = 300;
export const MAX_ZIP_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;

export type PrimaryModelFormat = Exclude<ImportedModelFormat, 'zip'>;

const MODEL_PRIORITY: PrimaryModelFormat[] = ['vrm', 'glb', 'gltf', 'fbx', 'dae', 'obj'];

const COMPANION_MIME_BY_EXT: Record<string, string> = {
  bin: 'application/octet-stream',
  mtl: 'text/plain',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  tga: 'image/x-tga',
  bmp: 'image/bmp',
};

export interface ZipCompanionFile {
  path: string;
  basename: string;
  ext: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface ExtractedZipBundle {
  primary: {
    path: string;
    dir: string;
    format: PrimaryModelFormat;
    bytes: Uint8Array;
  };
  companions: ZipCompanionFile[];
  mtlFile: ZipCompanionFile | null;
  resolveCompanion: (requestedUrl: string) => ZipCompanionFile | undefined;
}

export interface ZipLoadingManagerHandle {
  manager: THREE.LoadingManager;
  waitForIdle: (timeoutMs?: number) => Promise<void>;
  dispose: () => void;
}

function getExtLower(path: string): string {
  const base = path.slice(path.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  if (dot < 0 || dot === base.length - 1) return '';
  return base.slice(dot + 1).toLowerCase();
}

function getDirPath(normalizedPath: string): string {
  const slash = normalizedPath.lastIndexOf('/');
  return slash < 0 ? '' : normalizedPath.slice(0, slash);
}

function getBasename(normalizedPath: string): string {
  const slash = normalizedPath.lastIndexOf('/');
  return slash < 0 ? normalizedPath : normalizedPath.slice(slash + 1);
}

export function isUnsafeZipPath(name: string): boolean {
  if (!name || name.includes('\0')) return true;
  if (name.startsWith('/') || name.startsWith('\\')) return true;
  if (/^[a-zA-Z]:/.test(name)) return true;
  const parts = name.split(/[\\/]+/);
  return parts.some((seg) => seg === '..');
}

export function isJunkZipEntry(name: string): boolean {
  const slashNorm = name.replace(/\\/g, '/');
  if (slashNorm.startsWith('__MACOSX/') || slashNorm.includes('/__MACOSX/')) {
    return true;
  }
  const base = slashNorm.slice(slashNorm.lastIndexOf('/') + 1);
  return base === '.DS_Store' || base === 'Thumbs.db' || base.startsWith('._');
}

function normalizeZipPath(name: string): string {
  return name
    .replace(/\\/g, '/')
    .replace(/^(?:\.\/)+/, '')
    .replace(/\/{2,}/g, '/');
}

function resolveRelativePath(baseDir: string, relPath: string): string | null {
  const combined = baseDir ? `${baseDir}/${relPath}` : relPath;
  const segments = combined.split('/');
  const out: string[] = [];
  for (const seg of segments) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (out.length === 0) return null;
      out.pop();
    } else {
      out.push(seg);
    }
  }
  return out.join('/');
}

function stripQueryAndDecode(url: string): string {
  const noHash = url.split('#')[0] ?? url;
  const noQuery = noHash.split('?')[0] ?? noHash;
  try {
    return decodeURIComponent(noQuery);
  } catch {
    return noQuery;
  }
}

export async function extractModelZipBundle(bytes: Uint8Array): Promise<ExtractedZipBundle> {
  const { unzipSync } = await import('fflate');

  let rejectionReason: string | null = null;
  let entryCount = 0;
  let totalUncompressed = 0;
  let files: Record<string, Uint8Array>;

  try {
    files = unzipSync(bytes, {
      filter(file) {
        entryCount += 1;
        if (entryCount > MAX_ZIP_ENTRIES) {
          rejectionReason ??= `ZIP archive contains too many entries (max ${MAX_ZIP_ENTRIES}).`;
          return false;
        }
        if (isUnsafeZipPath(file.name)) {
          rejectionReason ??= 'ZIP archive contains an unsafe file path.';
          return false;
        }
        if (file.name.endsWith('/') || file.name.endsWith('\\') || isJunkZipEntry(file.name)) {
          return false;
        }
        totalUncompressed += file.originalSize;
        if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
          rejectionReason ??= 'ZIP archive expands to more than 200 MB.';
          return false;
        }
        return true;
      },
    });
  } catch {
    throw new Error(
      'This .zip file could not be opened — it may be corrupted or not a valid ZIP archive.',
    );
  }

  if (rejectionReason) {
    throw new Error(rejectionReason);
  }

  // The central directory's declared sizes can be forged, so validate the actually
  // decoded payloads before touching them.
  let actualTotalBytes = 0;
  for (const entry of Object.values(files)) {
    actualTotalBytes += entry.byteLength;
    if (actualTotalBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new Error('ZIP archive expands to more than 200 MB.');
    }
  }

  const modelCandidates: Array<{
    path: string;
    format: PrimaryModelFormat;
    priority: number;
    depth: number;
    bytes: Uint8Array;
  }> = [];
  const companions: ZipCompanionFile[] = [];

  for (const [rawName, entryBytes] of Object.entries(files)) {
    if (isUnsafeZipPath(rawName)) {
      throw new Error('ZIP archive contains an unsafe file path.');
    }
    if (rawName.endsWith('/') || rawName.endsWith('\\') || isJunkZipEntry(rawName)) {
      continue;
    }

    const path = normalizeZipPath(rawName);
    const detected = detectModelFormat(path);
    if (detected && detected !== 'zip') {
      const priority = MODEL_PRIORITY.indexOf(detected);
      if (priority >= 0) {
        modelCandidates.push({
          path,
          format: detected,
          priority,
          depth: path.split('/').length,
          bytes: entryBytes,
        });
        continue;
      }
    }

    const ext = getExtLower(path);
    const mimeType = COMPANION_MIME_BY_EXT[ext];
    if (mimeType) {
      companions.push({
        path,
        basename: getBasename(path),
        ext,
        mimeType,
        bytes: entryBytes,
      });
    }
  }

  if (modelCandidates.length === 0) {
    throw new Error(
      'No 3D model (.glb, .gltf, .vrm, .fbx, .obj, or .dae) was found inside this ZIP file.',
    );
  }

  modelCandidates.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (a.depth !== b.depth) return a.depth - b.depth;
    return a.path.localeCompare(b.path);
  });

  const primaryEntry = modelCandidates[0]!;
  const primaryDir = getDirPath(primaryEntry.path);

  const byPath = new Map<string, ZipCompanionFile>();
  const byLowerPath = new Map<string, ZipCompanionFile>();
  const byBasename = new Map<string, ZipCompanionFile>();

  // Sort companions so files in primaryDir and shallower paths win basename collisions
  const sortedCompanions = [...companions].sort((a, b) => {
    const aInPrimaryDir = getDirPath(a.path) === primaryDir ? 0 : 1;
    const bInPrimaryDir = getDirPath(b.path) === primaryDir ? 0 : 1;
    if (aInPrimaryDir !== bInPrimaryDir) return aInPrimaryDir - bInPrimaryDir;
    const aDepth = a.path.split('/').length;
    const bDepth = b.path.split('/').length;
    if (aDepth !== bDepth) return aDepth - bDepth;
    return a.path.localeCompare(b.path);
  });

  for (const c of sortedCompanions) {
    byPath.set(c.path, c);
    byLowerPath.set(c.path.toLowerCase(), c);
    const baseLower = c.basename.toLowerCase();
    if (!byBasename.has(baseLower)) {
      byBasename.set(baseLower, c);
    }
  }

  const resolveCompanion = (requestedUrl: string): ZipCompanionFile | undefined => {
    if (!requestedUrl || requestedUrl.startsWith('data:') || requestedUrl.startsWith('blob:')) {
      return undefined;
    }
    if (/^https?:\/\//i.test(requestedUrl)) {
      return undefined;
    }

    const cleaned = stripQueryAndDecode(requestedUrl)
      .replace(/^file:\/\//i, '')
      .replace(/\\/g, '/')
      .replace(/^(?:\.\/)+/, '')
      .replace(/\/{2,}/g, '/');

    if (!cleaned) return undefined;

    // 1. Direct normalized path match
    const direct = byPath.get(cleaned) ?? byLowerPath.get(cleaned.toLowerCase());
    if (direct) return direct;

    // 2. Relative to the primary model's directory (handles ../textures/foo.png)
    const rel = resolveRelativePath(primaryDir, cleaned);
    if (rel) {
      const relHit = byPath.get(rel) ?? byLowerPath.get(rel.toLowerCase());
      if (relHit) return relHit;
    }

    // 3. Basename fallback (handles absolute artist paths like C:\Users\...\diffuse.png)
    const base = getBasename(cleaned).toLowerCase();
    if (!base) return undefined;
    return byBasename.get(base);
  };

  // Detect matching .mtl file when primary model is .obj
  let mtlFile: ZipCompanionFile | null = null;
  if (primaryEntry.format === 'obj') {
    const mtls = sortedCompanions.filter((c) => c.ext === 'mtl');
    if (mtls.length > 0) {
      const objBase = getBasename(primaryEntry.path);
      const objStem = objBase.slice(0, objBase.lastIndexOf('.')).toLowerCase();
      const sameStemInDir = mtls.find((m) => {
        const mStem = m.basename.slice(0, m.basename.lastIndexOf('.')).toLowerCase();
        return getDirPath(m.path) === primaryDir && mStem === objStem;
      });
      const anyInDir = mtls.find((m) => getDirPath(m.path) === primaryDir);
      mtlFile = sameStemInDir ?? anyInDir ?? (mtls.length === 1 ? mtls[0]! : null);
    }
  }

  return {
    primary: {
      path: primaryEntry.path,
      dir: primaryDir,
      format: primaryEntry.format,
      bytes: primaryEntry.bytes,
    },
    companions,
    mtlFile,
    resolveCompanion,
  };
}

export function createZipLoadingManager(
  bundle: Pick<ExtractedZipBundle, 'resolveCompanion'>,
): ZipLoadingManagerHandle {
  const manager = new THREE.LoadingManager();
  const createdUrls: string[] = [];
  const urlByPath = new Map<string, string>();
  let disposed = false;
  let pending = 0;
  let idleCallbacks: Array<() => void> = [];

  const origItemStart = manager.itemStart.bind(manager);
  const origItemEnd = manager.itemEnd.bind(manager);

  manager.itemStart = (url: string) => {
    pending += 1;
    origItemStart(url);
  };

  manager.itemEnd = (url: string) => {
    origItemEnd(url);
    pending = Math.max(0, pending - 1);
    if (pending === 0 && idleCallbacks.length > 0) {
      const cbs = idleCallbacks;
      idleCallbacks = [];
      for (const cb of cbs) cb();
    }
  };

  manager.setURLModifier((url: string) => {
    if (disposed || !url || url.startsWith('data:') || url.startsWith('blob:')) {
      return url;
    }

    const companion = bundle.resolveCompanion(url);
    if (!companion) return url;

    const existing = urlByPath.get(companion.path);
    if (existing) return existing;

    if (typeof URL.createObjectURL !== 'function') {
      return url;
    }

    const copy = new Uint8Array(companion.bytes.byteLength);
    copy.set(companion.bytes);
    const blobUrl = URL.createObjectURL(new Blob([copy], { type: companion.mimeType }));
    urlByPath.set(companion.path, blobUrl);
    createdUrls.push(blobUrl);
    return blobUrl;
  });

  const waitForIdle = (timeoutMs = 5000): Promise<void> => {
    if (pending === 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, timeoutMs);
      idleCallbacks.push(finish);
    });
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (typeof URL.revokeObjectURL === 'function') {
      for (const u of createdUrls) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      }
    }
    createdUrls.length = 0;
    urlByPath.clear();
  };

  return { manager, waitForIdle, dispose };
}
