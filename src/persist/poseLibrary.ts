import { get, set } from 'idb-keyval';
import type { Quat, Vec3 } from '../doc/types';
import { HUMAN_BONES, type HumanBone } from '../rig/humanBones';

/**
 * Custom poses the user saved and the poses they starred. Kept under their own keys so a
 * pose library can never corrupt (or be corrupted by) the document autosave.
 */
export const CUSTOM_POSES_KEY = 'ripplepose:custom-poses:v1';
export const CUSTOM_POSES_BACKUP_KEY = 'ripplepose:custom-poses:backup:v1';
export const FAVOURITE_POSES_KEY = 'ripplepose:fav-poses:v1';

/** A saved pose: joint rotations, hips offset, and an optional preview thumbnail. */
export interface CustomPose {
  id: string;
  name: string;
  createdAt: number;
  pose: Partial<Record<HumanBone, Quat>>;
  rootOffset: Vec3;
  thumbnail?: string;
}

export interface SaveCustomPoseResult {
  ok: boolean;
  pose: CustomPose;
  poses: CustomPose[];
  warning?: string;
}

export interface DeleteCustomPoseResult {
  ok: boolean;
  poses: CustomPose[];
  warning?: string;
}

/** Storage may never answer (a hung IndexedDB), so every read and write has a ceiling. */
export const READ_TIMEOUT_MS = 3000;
export const WRITE_TIMEOUT_MS = 5000;

/** Longest name we keep; longer input is trimmed rather than rejected. */
export const MAX_POSE_NAME = 60;

const MAX_THUMB_WIDTH = 160;
const MAX_THUMB_HEIGHT = 200;
const THUMB_JPEG_QUALITY = 0.78;
const COMPACT_THUMB_PASSTHROUGH_LEN = 16_000;
const MAX_SVG_THUMB_LEN = 32_000;
const MAX_STORED_THUMB_LEN = 80_000;
const MAX_LOCAL_BACKUP_CHARS = 1_500_000;

/**
 * In-memory hydrated cache so a slow IndexedDB read timeout never returns `[]` and wipes
 * previously saved poses during a session.
 */
let cachedPoses: CustomPose[] | null = null;

/** Serializes all custom-pose writes so concurrent saves/deletes never clobber each other. */
let writeQueue: Promise<void> = Promise.resolve();

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(task, task);
  writeQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

/** Test-only helper to simulate a fresh page load without module-level cache. */
export function resetPoseLibraryCacheForTests(): void {
  cachedPoses = null;
  writeQueue = Promise.resolve();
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

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Named bones only: a corrupt save must never smuggle in unknown joints. */
const BONES: ReadonlySet<string> = new Set(HUMAN_BONES);

const isBone = (v: string): v is HumanBone => BONES.has(v);

function isQuat(v: unknown): v is Quat {
  return Array.isArray(v) && v.length === 4 && v.every(isNum);
}

function isVec3(v: unknown): v is Vec3 {
  return Array.isArray(v) && v.length === 3 && v.every(isNum);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Copies the bone rotations we understand, dropping anything malformed. */
function sanitisePose(raw: unknown): Partial<Record<HumanBone, Quat>> {
  const pose: Partial<Record<HumanBone, Quat>> = {};
  if (!isRecord(raw)) return pose;
  for (const [bone, q] of Object.entries(raw)) {
    if (!isBone(bone) || !isQuat(q)) continue;
    pose[bone] = [q[0], q[1], q[2], q[3]];
  }
  return pose;
}

function sanitiseName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const name = raw.trim().slice(0, MAX_POSE_NAME);
  return name.length > 0 ? name : undefined;
}

/** A stored entry as a CustomPose, or undefined when it is too broken to show. */
function toCustomPose(raw: unknown): CustomPose | undefined {
  if (!isRecord(raw)) return undefined;
  const { id, createdAt } = raw;
  if (typeof id !== 'string' || id.length === 0) return undefined;
  if (!isNum(createdAt)) return undefined;
  const name = sanitiseName(raw.name) ?? 'Untitled pose';
  const pose = sanitisePose(raw.pose);
  const rootOffset: Vec3 = isVec3(raw.rootOffset) ? [raw.rootOffset[0], raw.rootOffset[1], raw.rootOffset[2]] : [0, 0, 0];
  const thumbnail = typeof raw.thumbnail === 'string' && raw.thumbnail.length > 0 ? raw.thumbnail : undefined;
  const out: CustomPose = { id, name, createdAt, pose, rootOffset };
  if (thumbnail) out.thumbnail = thumbnail;
  return out;
}

function sanitisePoseList(raw: unknown): CustomPose[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(toCustomPose)
    .filter((p): p is CustomPose => p !== undefined)
    .sort(byNewest);
}

/** Newest first. Equal timestamps keep their stored order (sort is stable). */
function byNewest(a: CustomPose, b: CustomPose): number {
  return b.createdAt - a.createdAt;
}

/**
 * Downscales large raster thumbnail data URLs to compact JPEG (max 160x200, quality 0.78)
 * so iPad Safari IndexedDB writes stay fast. Falls back gracefully to `undefined` if huge.
 */
async function compactThumbnail(raw: unknown): Promise<string | undefined> {
  if (typeof raw !== 'string' || raw.length === 0) return undefined;
  if (raw.startsWith('data:image/svg+xml')) {
    return raw.length <= MAX_SVG_THUMB_LEN ? raw : undefined;
  }
  if (!raw.startsWith('data:image/')) {
    return raw.length <= MAX_STORED_THUMB_LEN ? raw : undefined;
  }
  if (raw.length <= COMPACT_THUMB_PASSTHROUGH_LEN) {
    return raw;
  }

  // Try downscaling via OffscreenCanvas / Canvas in browser environments.
  if (typeof Image !== 'undefined' && typeof document !== 'undefined') {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Thumbnail decode failed'));
        el.src = raw;
      });
      const srcW = Math.max(1, img.naturalWidth || img.width || MAX_THUMB_WIDTH);
      const srcH = Math.max(1, img.naturalHeight || img.height || MAX_THUMB_HEIGHT);
      const scale = Math.min(1, MAX_THUMB_WIDTH / srcW, MAX_THUMB_HEIGHT / srcH);
      const dstW = Math.max(1, Math.round(srcW * scale));
      const dstH = Math.max(1, Math.round(srcH * scale));

      if (typeof OffscreenCanvas !== 'undefined') {
        const off = new OffscreenCanvas(dstW, dstH);
        const ctx = off.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, dstW, dstH);
          const blob = await off.convertToBlob({ type: 'image/jpeg', quality: THUMB_JPEG_QUALITY });
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
            reader.onerror = () => reject(new Error('Blob read failed'));
            reader.readAsDataURL(blob);
          });
          if (dataUrl && dataUrl.length <= MAX_STORED_THUMB_LEN) return dataUrl;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = dstW;
      canvas.height = dstH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, dstW, dstH);
        const jpeg = canvas.toDataURL('image/jpeg', THUMB_JPEG_QUALITY);
        if (jpeg && jpeg.length <= MAX_STORED_THUMB_LEN) return jpeg;
      }
    } catch {
      // Fall through to size check.
    }
  }

  return raw.length <= MAX_STORED_THUMB_LEN ? raw : undefined;
}

function readBackupPoses(): CustomPose[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CUSTOM_POSES_BACKUP_KEY);
    if (!raw) return [];
    return sanitisePoseList(JSON.parse(raw));
  } catch {
    return [];
  }
}

function writeBackupPoses(poses: CustomPose[]): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    let json = JSON.stringify(poses);
    if (json.length > MAX_LOCAL_BACKUP_CHARS) {
      // Strip thumbnails so pose data still fits safely under 1.5 MB.
      const stripped = poses.map(({ thumbnail: _t, ...rest }) => rest);
      json = JSON.stringify(stripped);
      if (json.length > MAX_LOCAL_BACKUP_CHARS) return false;
    }
    localStorage.setItem(CUSTOM_POSES_BACKUP_KEY, json);
    return true;
  } catch {
    return false;
  }
}

/**
 * Saved custom poses, newest first. Uses an in-memory cache and a localStorage backup so
 * a slow IndexedDB read timeout or Safari storage hiccup never returns `[]` and wipes poses.
 */
export async function loadCustomPoses(): Promise<CustomPose[]> {
  try {
    const raw = await withTimeout(get(CUSTOM_POSES_KEY), READ_TIMEOUT_MS, 'Loading your poses');
    if (Array.isArray(raw)) {
      const parsed = sanitisePoseList(raw);
      if (parsed.length > 0) {
        cachedPoses = parsed;
        if (readBackupPoses().length === 0) {
          writeBackupPoses(parsed);
        }
        return parsed;
      }
      // IndexedDB returned an empty array (e.g. fresh DB or evicted). Check in-memory cache / backup.
      if (cachedPoses && cachedPoses.length > 0) {
        return cachedPoses;
      }
      const backup = readBackupPoses();
      if (backup.length > 0) {
        cachedPoses = backup;
        void persist(CUSTOM_POSES_KEY, backup, 'Restoring your poses');
        return backup;
      }
      cachedPoses = [];
      return [];
    }
  } catch {
    // Fall through to cache / localStorage backup.
  }

  if (cachedPoses !== null) {
    return cachedPoses;
  }
  const backup = readBackupPoses();
  if (backup.length > 0) {
    cachedPoses = backup;
    return backup;
  }
  return [];
}

let fallbackSeq = 0;

function newPoseId(): string {
  fallbackSeq += 1;
  return `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${fallbackSeq.toString(36)}`;
}

/**
 * Saves a pose at the top of the library, returning status + updated list.
 * Serialized so concurrent saves never overwrite each other.
 */
export async function saveCustomPoseWithStatus(
  input: Omit<CustomPose, 'id' | 'createdAt'>,
): Promise<SaveCustomPoseResult> {
  const thumbnail = await compactThumbnail(input.thumbnail);
  const pose: CustomPose = {
    id: newPoseId(),
    name: sanitiseName(input.name) ?? 'Untitled pose',
    createdAt: Date.now(),
    pose: sanitisePose(input.pose),
    rootOffset: isVec3(input.rootOffset) ? [input.rootOffset[0], input.rootOffset[1], input.rootOffset[2]] : [0, 0, 0],
  };
  if (thumbnail) pose.thumbnail = thumbnail;

  return enqueueWrite(async () => {
    const existing = cachedPoses !== null ? cachedPoses : await loadCustomPoses();
    const next = [pose, ...existing.filter((p) => p.id !== pose.id)];
    cachedPoses = next;

    const backupOk = writeBackupPoses(next);
    const idbOk = await persist(CUSTOM_POSES_KEY, next, 'Saving your pose');
    const ok = idbOk || backupOk;

    return ok
      ? { ok: true, pose, poses: next }
      : {
          ok: false,
          pose,
          poses: next,
          warning: 'Pose kept for this session, but browser storage is full or unavailable.',
        };
  });
}

/**
 * Saves a pose at the top of the library and returns it, id and timestamp filled in.
 * Preserves the simple return signature for callers/tests.
 */
export async function saveCustomPose(input: Omit<CustomPose, 'id' | 'createdAt'>): Promise<CustomPose> {
  const res = await saveCustomPoseWithStatus(input);
  return res.pose;
}

/** Removes one saved pose and returns status + remaining list, newest first. */
export async function deleteCustomPoseWithStatus(id: string): Promise<DeleteCustomPoseResult> {
  return enqueueWrite(async () => {
    const existing = cachedPoses !== null ? cachedPoses : await loadCustomPoses();
    const next = existing.filter((p) => p.id !== id);
    cachedPoses = next;

    if (next.length === existing.length) {
      return { ok: true, poses: next };
    }

    const backupOk = writeBackupPoses(next);
    const idbOk = await persist(CUSTOM_POSES_KEY, next, 'Deleting your pose');
    const ok = idbOk || backupOk;
    return ok
      ? { ok: true, poses: next }
      : {
          ok: false,
          poses: next,
          warning: 'Pose removed for this session, but browser storage could not be updated.',
        };
  });
}

/** Removes one saved pose and returns the remaining list, newest first. */
export async function deleteCustomPose(id: string): Promise<CustomPose[]> {
  const res = await deleteCustomPoseWithStatus(id);
  return res.poses;
}

/** Starred pose ids (built-in or custom). Unknown/corrupt values are dropped. */
export async function loadFavouritePoseIds(): Promise<string[]> {
  try {
    const raw = await withTimeout(get(FAVOURITE_POSES_KEY), READ_TIMEOUT_MS, 'Loading your favourites');
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const id of raw) {
      if (typeof id !== 'string' || id.length === 0 || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
    return ids;
  } catch {
    return [];
  }
}

/** Replaces the starred set. Best-effort, like every other write here. */
export async function saveFavouritePoseIds(ids: string[]): Promise<void> {
  const clean = [...new Set(ids.filter((id) => typeof id === 'string' && id.length > 0))];
  await persist(FAVOURITE_POSES_KEY, clean, 'Saving your favourites');
}

async function persist(key: string, value: unknown, what: string): Promise<boolean> {
  try {
    await withTimeout(set(key, value), WRITE_TIMEOUT_MS, what);
    return true;
  } catch (e) {
    // Never break the UI over a full or unavailable database.
    console.warn(`${what} failed`, e);
    return false;
  }
}
