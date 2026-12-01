import { get, set } from 'idb-keyval';
import { parseLook } from '../doc/schema';
import type { LookState } from '../doc/types';

export const CUSTOM_LOOK_PRESETS_KEY = 'ripplepose:custom-look-presets:v1';

export const READ_TIMEOUT_MS = 3000;
export const WRITE_TIMEOUT_MS = 5000;

export const MAX_LOOK_PRESET_NAME = 50;
export const MAX_CUSTOM_LOOK_PRESETS = 24;

export interface CustomLookPreset {
  id: string;
  name: string;
  createdAt: number;
  look: LookState;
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

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function sanitiseName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const name = raw.trim().slice(0, MAX_LOOK_PRESET_NAME);
  return name.length > 0 ? name : undefined;
}

function toCustomLookPreset(raw: unknown): CustomLookPreset | undefined {
  if (!isRecord(raw)) return undefined;
  const { id, createdAt } = raw;
  if (typeof id !== 'string' || id.length === 0) return undefined;
  if (!isNum(createdAt)) return undefined;
  if (!isRecord(raw.look)) return undefined;
  const name = sanitiseName(raw.name) ?? 'Untitled look';
  const look = parseLook(raw.look);
  return { id, name, createdAt, look };
}

function byNewest(a: CustomLookPreset, b: CustomLookPreset): number {
  return b.createdAt - a.createdAt;
}

let fallbackSeq = 0;

function newLookPresetId(): string {
  fallbackSeq += 1;
  return `look-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${fallbackSeq.toString(36)}`;
}

async function persist(key: string, value: unknown, what: string): Promise<void> {
  try {
    await withTimeout(set(key, value), WRITE_TIMEOUT_MS, what);
  } catch (e) {
    console.warn(`${what} failed`, e);
  }
}

export async function loadCustomLookPresets(): Promise<CustomLookPreset[]> {
  try {
    const raw = await withTimeout(get(CUSTOM_LOOK_PRESETS_KEY), READ_TIMEOUT_MS, 'Loading your look presets');
    if (!Array.isArray(raw)) return [];
    return raw
      .map(toCustomLookPreset)
      .filter((p): p is CustomLookPreset => p !== undefined)
      .sort(byNewest)
      .slice(0, MAX_CUSTOM_LOOK_PRESETS);
  } catch {
    return [];
  }
}

export async function saveCustomLookPreset(name: string, look: LookState): Promise<CustomLookPreset> {
  const entry: CustomLookPreset = {
    id: newLookPresetId(),
    name: sanitiseName(name) ?? 'Untitled look',
    createdAt: Date.now(),
    look: parseLook(look),
  };

  const existing = await loadCustomLookPresets();
  const next = [entry, ...existing.filter((p) => p.id !== entry.id)].slice(0, MAX_CUSTOM_LOOK_PRESETS);
  await persist(CUSTOM_LOOK_PRESETS_KEY, next, 'Saving your look preset');
  return entry;
}

export async function deleteCustomLookPreset(id: string): Promise<CustomLookPreset[]> {
  const existing = await loadCustomLookPresets();
  const next = existing.filter((p) => p.id !== id);
  if (next.length !== existing.length) {
    await persist(CUSTOM_LOOK_PRESETS_KEY, next, 'Deleting your look preset');
  }
  return next;
}
