import { del, get, set } from 'idb-keyval';
import { create } from 'zustand';
import { createDefaultDoc } from '../doc/defaults';
import { parseSceneDoc } from '../doc/schema';
import type { SceneDoc } from '../doc/types';
import { collectReferencedAssetIds, pruneUnusedAssets } from './assetStore';
import { loadAutosave, saveAutosave } from './autosave';

export const PROJECTS_INDEX_KEY = 'ripplepose:projects:v1';
export const ACTIVE_PROJECT_KEY = 'ripplepose:active-project:v1';
export const projectDocKey = (id: string) => `ripplepose:project:${id}`;

export const MAX_PROJECTS = 100;
export const MAX_PROJECT_NAME = 60;
export const READ_TIMEOUT_MS = 3000;
export const WRITE_TIMEOUT_MS = 5000;

export interface ProjectMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  objectCount: number;
  thumbnail: string | null;
}

export interface ProjectsState {
  projects: ProjectMeta[];
  activeId: string | null;
  loaded: boolean;
}

export const useProjects = create<ProjectsState>(() => ({
  projects: [],
  activeId: null,
  loaded: false,
}));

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

function sanitiseName(raw: unknown, fallback = 'Untitled Scene'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().slice(0, MAX_PROJECT_NAME);
  return trimmed.length > 0 ? trimmed : fallback;
}

function toProjectMeta(raw: unknown): ProjectMeta | undefined {
  if (!isRecord(raw)) return undefined;
  const { id, createdAt, updatedAt, objectCount, thumbnail } = raw;
  if (typeof id !== 'string' || id.length === 0) return undefined;
  if (!isNum(createdAt) || !isNum(updatedAt)) return undefined;
  return {
    id,
    name: sanitiseName(raw.name),
    createdAt,
    updatedAt,
    objectCount: isNum(objectCount) && objectCount >= 0 ? Math.floor(objectCount) : 0,
    thumbnail: typeof thumbnail === 'string' && thumbnail.length > 0 ? thumbnail : null,
  };
}

function byNewest(a: ProjectMeta, b: ProjectMeta): number {
  return b.updatedAt - a.updatedAt;
}

let fallbackSeq = 0;

function newProjectId(): string {
  fallbackSeq += 1;
  return `proj-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${fallbackSeq.toString(36)}`;
}

async function safeGet<T = unknown>(key: string, what: string): Promise<T | undefined> {
  try {
    return await withTimeout(get<T>(key), READ_TIMEOUT_MS, what);
  } catch (e) {
    console.warn(`${what} failed`, e);
    return undefined;
  }
}

async function safeSet(key: string, value: unknown, what: string): Promise<void> {
  try {
    await withTimeout(set(key, value), WRITE_TIMEOUT_MS, what);
  } catch (e) {
    console.warn(`${what} failed`, e);
  }
}

async function safeDel(key: string, what: string): Promise<void> {
  try {
    await withTimeout(del(key), WRITE_TIMEOUT_MS, what);
  } catch (e) {
    console.warn(`${what} failed`, e);
  }
}

async function safeSaveAutosave(doc: SceneDoc): Promise<void> {
  try {
    await saveAutosave(doc);
  } catch (e) {
    console.warn('Mirroring to autosave failed', e);
  }
}

async function pruneUnreferencedProjectAssets(keptProjects: ProjectMeta[], currentDoc?: SceneDoc): Promise<void> {
  try {
    const keepIds = new Set<string>();
    const collectFromDoc = (doc: SceneDoc) => {
      for (const ref of collectReferencedAssetIds(doc)) {
        keepIds.add(ref.assetId);
      }
    };
    if (currentDoc) collectFromDoc(currentDoc);

    try {
      const autosave = await withTimeout(loadAutosave(), READ_TIMEOUT_MS, 'Loading autosave for asset prune');
      collectFromDoc(autosave.doc);
    } catch {
      // Best-effort.
    }

    const docs = await Promise.all(
      keptProjects.map((p) => safeGet<unknown>(projectDocKey(p.id), 'Loading project for asset prune')),
    );
    for (const raw of docs) {
      if (raw === undefined) continue;
      const parsed = parseSceneDoc(raw);
      if (parsed.ok) collectFromDoc(parsed.doc);
    }

    await pruneUnusedAssets(keepIds);
  } catch {
    // Best-effort; never block or throw.
  }
}

function nextUntitledName(existing: ProjectMeta[]): string {
  const names = new Set(existing.map((p) => p.name));
  if (!names.has('Untitled Scene')) return 'Untitled Scene';
  let n = 2;
  while (names.has(`Untitled Scene ${n}`)) n += 1;
  return `Untitled Scene ${n}`;
}

function capProjects(list: ProjectMeta[]): { kept: ProjectMeta[]; evictedIds: string[] } {
  const sorted = [...list].sort(byNewest);
  const kept = sorted.slice(0, MAX_PROJECTS);
  const evictedIds = sorted.slice(MAX_PROJECTS).map((p) => p.id);
  return { kept, evictedIds };
}

export function countSceneSubjects(doc: SceneDoc): number {
  return Object.values(doc.objects).filter((o) => o.kind !== 'group').length;
}

export async function bootProjects(): Promise<{ doc: SceneDoc; notice: string | null; activeId: string }> {
  let autosave: { doc: SceneDoc; notice?: string; fromAutosave?: boolean };
  try {
    autosave = await withTimeout(loadAutosave(), READ_TIMEOUT_MS, 'Loading your saved work');
  } catch {
    autosave = { doc: createDefaultDoc() };
  }

  const rawIndex = await safeGet<unknown>(PROJECTS_INDEX_KEY, 'Loading projects');
  const rawActiveId = await safeGet<unknown>(ACTIVE_PROJECT_KEY, 'Loading active project');

  const projects: ProjectMeta[] = Array.isArray(rawIndex)
    ? rawIndex
        .map(toProjectMeta)
        .filter((p): p is ProjectMeta => p !== undefined)
        .sort(byNewest)
        .slice(0, MAX_PROJECTS)
    : [];

  if (projects.length === 0) {
    const now = Date.now();
    const meta: ProjectMeta = {
      id: newProjectId(),
      name: 'Untitled Scene',
      createdAt: now,
      updatedAt: now,
      objectCount: countSceneSubjects(autosave.doc),
      thumbnail: null,
    };
    await Promise.all([
      safeSet(projectDocKey(meta.id), autosave.doc, 'Saving initial project'),
      safeSet(PROJECTS_INDEX_KEY, [meta], 'Saving projects index'),
      safeSet(ACTIVE_PROJECT_KEY, meta.id, 'Saving active project'),
    ]);
    useProjects.setState({ projects: [meta], activeId: meta.id, loaded: true });
    return { doc: autosave.doc, notice: autosave.notice ?? null, activeId: meta.id };
  }

  const activeId =
    typeof rawActiveId === 'string' && projects.some((p) => p.id === rawActiveId)
      ? rawActiveId
      : projects[0].id;

  if (autosave.fromAutosave) {
    const now = Date.now();
    const nextProjects = projects
      .map((p) =>
        p.id === activeId
          ? { ...p, updatedAt: now, objectCount: countSceneSubjects(autosave.doc) }
          : p,
      )
      .sort(byNewest);
    await Promise.all([
      safeSet(projectDocKey(activeId), autosave.doc, 'Syncing autosave to active project'),
      safeSet(PROJECTS_INDEX_KEY, nextProjects, 'Updating projects index'),
      safeSet(ACTIVE_PROJECT_KEY, activeId, 'Saving active project'),
    ]);
    useProjects.setState({ projects: nextProjects, activeId, loaded: true });
    return { doc: autosave.doc, notice: autosave.notice ?? null, activeId };
  }

  const rawDoc = await safeGet<unknown>(projectDocKey(activeId), 'Loading active project scene');
  const parsed = rawDoc !== undefined ? parseSceneDoc(rawDoc) : null;
  const doc = parsed && parsed.ok ? parsed.doc : createDefaultDoc();

  if (rawActiveId !== activeId) {
    await safeSet(ACTIVE_PROJECT_KEY, activeId, 'Saving active project');
  }

  useProjects.setState({ projects, activeId, loaded: true });
  return { doc, notice: autosave.notice ?? null, activeId };
}

export async function syncActiveProject(doc: SceneDoc, thumbnail?: string | null): Promise<void> {
  const { activeId, projects } = useProjects.getState();
  if (!activeId) return;

  const now = Date.now();
  const nextProjects = projects
    .map((p) => {
      if (p.id !== activeId) return p;
      return {
        ...p,
        updatedAt: now,
        objectCount: countSceneSubjects(doc),
        thumbnail: thumbnail !== undefined ? thumbnail : p.thumbnail,
      };
    })
    .sort(byNewest);

  useProjects.setState({ projects: nextProjects });

  await Promise.all([
    safeSet(projectDocKey(activeId), doc, 'Syncing active project'),
    safeSet(PROJECTS_INDEX_KEY, nextProjects, 'Updating projects index'),
  ]);
}

export async function createProject(
  name?: string,
  initialDoc?: SceneDoc,
): Promise<{ meta: ProjectMeta; doc: SceneDoc }> {
  const { projects } = useProjects.getState();
  const doc = initialDoc ? structuredClone(initialDoc) : createDefaultDoc();
  const now = Date.now();
  const cleanName =
    typeof name === 'string' && name.trim().length > 0
      ? sanitiseName(name)
      : nextUntitledName(projects);

  const meta: ProjectMeta = {
    id: newProjectId(),
    name: cleanName,
    createdAt: now,
    updatedAt: now,
    objectCount: countSceneSubjects(doc),
    thumbnail: null,
  };

  const { kept, evictedIds } = capProjects([meta, ...projects]);
  useProjects.setState({ projects: kept, activeId: meta.id, loaded: true });

  await Promise.all([
    safeSet(projectDocKey(meta.id), doc, 'Saving new project'),
    safeSet(PROJECTS_INDEX_KEY, kept, 'Saving projects index'),
    safeSet(ACTIVE_PROJECT_KEY, meta.id, 'Saving active project'),
    safeSaveAutosave(doc),
    ...evictedIds.map((id) => safeDel(projectDocKey(id), 'Pruning oldest project')),
  ]);
  if (evictedIds.length > 0) {
    void pruneUnreferencedProjectAssets(kept, doc);
  }

  return { meta, doc };
}

export async function switchProject(id: string): Promise<SceneDoc | null> {
  const { projects } = useProjects.getState();
  if (!projects.some((p) => p.id === id)) return null;

  const raw = await safeGet<unknown>(projectDocKey(id), 'Loading project');
  if (raw === undefined) return null;
  const parsed = parseSceneDoc(raw);
  if (!parsed.ok) return null;

  useProjects.setState({ activeId: id });
  await Promise.all([
    safeSet(ACTIVE_PROJECT_KEY, id, 'Saving active project'),
    safeSaveAutosave(parsed.doc),
  ]);

  return parsed.doc;
}

export async function duplicateProject(id: string): Promise<{ meta: ProjectMeta; doc: SceneDoc } | null> {
  const { projects } = useProjects.getState();
  const source = projects.find((p) => p.id === id);
  if (!source) return null;

  const raw = await safeGet<unknown>(projectDocKey(id), 'Loading project to duplicate');
  if (raw === undefined) return null;
  const parsed = parseSceneDoc(raw);
  if (!parsed.ok) return null;

  const doc = structuredClone(parsed.doc);
  const now = Date.now();
  const meta: ProjectMeta = {
    id: newProjectId(),
    name: sanitiseName(`${source.name} Copy`),
    createdAt: now,
    updatedAt: now,
    objectCount: countSceneSubjects(doc),
    thumbnail: source.thumbnail,
  };

  const { kept, evictedIds } = capProjects([meta, ...projects]);
  useProjects.setState({ projects: kept });

  await Promise.all([
    safeSet(projectDocKey(meta.id), doc, 'Saving duplicated project'),
    safeSet(PROJECTS_INDEX_KEY, kept, 'Saving projects index'),
    ...evictedIds.map((evictedId) => safeDel(projectDocKey(evictedId), 'Pruning oldest project')),
  ]);
  if (evictedIds.length > 0) {
    void pruneUnreferencedProjectAssets(kept, doc);
  }

  return { meta, doc };
}

export async function renameProject(id: string, name: string): Promise<ProjectMeta | null> {
  const { projects } = useProjects.getState();
  if (!projects.some((p) => p.id === id)) return null;

  const cleanName = sanitiseName(name, 'Untitled Scene');
  const now = Date.now();
  let updatedMeta: ProjectMeta | null = null;

  const nextProjects = projects
    .map((p) => {
      if (p.id !== id) return p;
      updatedMeta = { ...p, name: cleanName, updatedAt: now };
      return updatedMeta;
    })
    .sort(byNewest);

  useProjects.setState({ projects: nextProjects });
  await safeSet(PROJECTS_INDEX_KEY, nextProjects, 'Renaming project');
  return updatedMeta;
}

export async function deleteProject(
  id: string,
): Promise<{ nextActiveId: string; nextDoc: SceneDoc | null }> {
  const { projects, activeId } = useProjects.getState();
  const remaining = projects.filter((p) => p.id !== id);
  await safeDel(projectDocKey(id), 'Deleting project');

  if (remaining.length === 0) {
    const freshDoc = createDefaultDoc();
    const now = Date.now();
    const freshMeta: ProjectMeta = {
      id: newProjectId(),
      name: 'Untitled Scene',
      createdAt: now,
      updatedAt: now,
      objectCount: countSceneSubjects(freshDoc),
      thumbnail: null,
    };
    useProjects.setState({ projects: [freshMeta], activeId: freshMeta.id, loaded: true });
    await Promise.all([
      safeSet(projectDocKey(freshMeta.id), freshDoc, 'Saving fresh project'),
      safeSet(PROJECTS_INDEX_KEY, [freshMeta], 'Saving projects index'),
      safeSet(ACTIVE_PROJECT_KEY, freshMeta.id, 'Saving active project'),
      safeSaveAutosave(freshDoc),
    ]);
    void pruneUnreferencedProjectAssets([freshMeta], freshDoc);
    return { nextActiveId: freshMeta.id, nextDoc: freshDoc };
  }

  if (id === activeId || !activeId || !remaining.some((p) => p.id === activeId)) {
    const nextActiveId = remaining[0].id;
    const raw = await safeGet<unknown>(projectDocKey(nextActiveId), 'Loading next project');
    const parsed = raw !== undefined ? parseSceneDoc(raw) : null;
    const nextDoc = parsed && parsed.ok ? parsed.doc : createDefaultDoc();

    useProjects.setState({ projects: remaining, activeId: nextActiveId, loaded: true });
    await Promise.all([
      safeSet(PROJECTS_INDEX_KEY, remaining, 'Updating projects index'),
      safeSet(ACTIVE_PROJECT_KEY, nextActiveId, 'Saving active project'),
      safeSaveAutosave(nextDoc),
    ]);
    void pruneUnreferencedProjectAssets(remaining, nextDoc);
    return { nextActiveId, nextDoc };
  }

  useProjects.setState({ projects: remaining });
  await safeSet(PROJECTS_INDEX_KEY, remaining, 'Updating projects index');
  void pruneUnreferencedProjectAssets(remaining);
  return { nextActiveId: activeId, nextDoc: null };
}

export async function importProject(params: {
  doc: SceneDoc;
  name: string;
  thumbnail?: string | null;
}): Promise<{ meta: ProjectMeta; doc: SceneDoc }> {
  const { projects } = useProjects.getState();
  const doc = structuredClone(params.doc);
  const now = Date.now();
  const meta: ProjectMeta = {
    id: newProjectId(),
    name: sanitiseName(params.name, 'Imported Scene'),
    createdAt: now,
    updatedAt: now,
    objectCount: countSceneSubjects(doc),
    thumbnail: params.thumbnail ?? null,
  };

  const { kept, evictedIds } = capProjects([meta, ...projects]);
  useProjects.setState({ projects: kept, activeId: meta.id, loaded: true });

  await Promise.all([
    safeSet(projectDocKey(meta.id), doc, 'Saving imported project'),
    safeSet(PROJECTS_INDEX_KEY, kept, 'Saving projects index'),
    safeSet(ACTIVE_PROJECT_KEY, meta.id, 'Saving active project'),
    safeSaveAutosave(doc),
    ...evictedIds.map((evictedId) => safeDel(projectDocKey(evictedId), 'Pruning oldest project')),
  ]);
  if (evictedIds.length > 0) {
    void pruneUnreferencedProjectAssets(kept, doc);
  }

  return { meta, doc };
}
