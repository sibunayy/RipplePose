import { get, set } from 'idb-keyval';
import type { Quat, Vec3 } from '../doc/types';
import { HUMAN_BONES, type HumanBone } from '../rig/humanBones';

/**
 * Custom poses the user saved and the poses they starred. Kept under their own keys so a
 * pose library can never corrupt (or be corrupted by) the document autosave.
 */
export const CUSTOM_POSES_KEY = 'ripplepose:custom-poses:v1';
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

/** Storage may never answer (a hung IndexedDB), so every read and write has a ceiling. */
export const READ_TIMEOUT_MS = 3000;
export const WRITE_TIMEOUT_MS = 5000;

/** Longest name we keep; longer input is trimmed rather than rejected. */
export const MAX_POSE_NAME = 60;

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

/** Newest first. Equal timestamps keep their stored order (sort is stable). */
function byNewest(a: CustomPose, b: CustomPose): number {
  return b.createdAt - a.createdAt;
}

/**
 * Saved custom poses, newest first. Anything corrupt is skipped rather than thrown, so a
 * bad write can never leave the library unusable — at worst the entry just disappears.
 */
export async function loadCustomPoses(): Promise<CustomPose[]> {
  try {
    const raw = await withTimeout(get(CUSTOM_POSES_KEY), READ_TIMEOUT_MS, 'Loading your poses');
    if (!Array.isArray(raw)) return [];
    return raw
      .map(toCustomPose)
      .filter((p): p is CustomPose => p !== undefined)
      .sort(byNewest);
  } catch {
    return [];
  }
}

let fallbackSeq = 0;

function newPoseId(): string {
  fallbackSeq += 1;
  return `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${fallbackSeq.toString(36)}`;
}

/**
 * Saves a pose at the top of the library and returns it, id and timestamp filled in.
 * The write is best-effort: a storage failure is logged and still resolves, so the pose the
 * user just made stays on screen for this session instead of vanishing.
 */
export async function saveCustomPose(input: Omit<CustomPose, 'id' | 'createdAt'>): Promise<CustomPose> {
  const pose: CustomPose = {
    id: newPoseId(),
    name: sanitiseName(input.name) ?? 'Untitled pose',
    createdAt: Date.now(),
    pose: sanitisePose(input.pose),
    rootOffset: isVec3(input.rootOffset) ? [input.rootOffset[0], input.rootOffset[1], input.rootOffset[2]] : [0, 0, 0],
  };
  const thumbnail = typeof input.thumbnail === 'string' && input.thumbnail.length > 0 ? input.thumbnail : undefined;
  if (thumbnail) pose.thumbnail = thumbnail;

  const existing = await loadCustomPoses();
  const next = [pose, ...existing.filter((p) => p.id !== pose.id)];
  await persist(CUSTOM_POSES_KEY, next, 'Saving your pose');
  return pose;
}

/** Removes one saved pose and returns the remaining list, newest first. */
export async function deleteCustomPose(id: string): Promise<CustomPose[]> {
  const existing = await loadCustomPoses();
  const next = existing.filter((p) => p.id !== id);
  if (next.length !== existing.length) await persist(CUSTOM_POSES_KEY, next, 'Deleting your pose');
  return next;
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

async function persist(key: string, value: unknown, what: string): Promise<void> {
  try {
    await withTimeout(set(key, value), WRITE_TIMEOUT_MS, what);
  } catch (e) {
    // Never break the UI over a full or unavailable database; the next load just won't see it.
    console.warn(`${what} failed`, e);
  }
}
