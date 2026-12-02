import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clear, get, keys, set } from 'idb-keyval';
import { createDefaultDoc } from '../../src/doc/defaults';
import { characterIn, type GroupObject } from '../../src/doc/types';
import { AUTOSAVE_KEY, CORRUPT_NOTICE, startAutosave } from '../../src/persist/autosave';
import {
  ACTIVE_PROJECT_KEY,
  bootProjects,
  countSceneSubjects,
  createProject,
  deleteProject,
  duplicateProject,
  importProject,
  MAX_PROJECT_NAME,
  MAX_PROJECTS,
  projectDocKey,
  PROJECTS_INDEX_KEY,
  renameProject,
  switchProject,
  syncActiveProject,
  useProjects,
} from '../../src/persist/projects';
import { useScene } from '../../src/store/sceneStore';

const bus = new EventTarget();
Object.assign(globalThis, {
  addEventListener: bus.addEventListener.bind(bus),
  removeEventListener: bus.removeEventListener.bind(bus),
  dispatchEvent: bus.dispatchEvent.bind(bus),
});

let handle: { flush(): Promise<void>; stop(): void } | undefined;

beforeEach(async () => {
  await clear();
  useProjects.setState({ projects: [], activeId: null, loaded: false });
  useScene.getState().replaceDoc(createDefaultDoc());
});

afterEach(() => {
  handle?.stop();
  handle = undefined;
  vi.restoreAllMocks();
});

describe('projects store & persistence', () => {
  it('seeds Project #1 from pre-existing ripplepose:autosave:v1 on first boot', async () => {
    const existing = createDefaultDoc();
    characterIn(existing, 'char-1')!.rotation = [0, 2.1, 0];
    await set(AUTOSAVE_KEY, existing);

    const booted = await bootProjects();
    expect(booted.notice).toBeNull();
    expect(characterIn(booted.doc, 'char-1')!.rotation[1]).toBe(2.1);

    const state = useProjects.getState();
    expect(state.loaded).toBe(true);
    expect(state.projects).toHaveLength(1);
    expect(state.projects[0].id).toBe(booted.activeId);
    expect(state.projects[0].name).toBe('Untitled Scene');
    expect(state.projects[0].objectCount).toBe(1);
    expect(await get(projectDocKey(booted.activeId))).toEqual(existing);
    expect(await get(ACTIVE_PROJECT_KEY)).toBe(booted.activeId);
  });

  it('preserves corrupt autosave recovery notice on boot', async () => {
    await set(AUTOSAVE_KEY, { schemaVersion: 99, bad: true });

    const booted = await bootProjects();
    expect(booted.notice).toBe(CORRUPT_NOTICE);
    expect(booted.doc).toEqual(createDefaultDoc());

    const allKeys = (await keys()).map(String);
    expect(allKeys.some((k) => k.startsWith('ripplepose:autosave:corrupt:'))).toBe(true);
  });

  it('syncs direct ripplepose:autosave:v1 writes into the active project on subsequent boots', async () => {
    await bootProjects();
    const firstId = useProjects.getState().activeId!;

    const e2eOverride = createDefaultDoc();
    characterIn(e2eOverride, 'char-1')!.rotation = [0, 0.77, 0];
    await set(AUTOSAVE_KEY, e2eOverride);

    const rebooted = await bootProjects();
    expect(rebooted.activeId).toBe(firstId);
    expect(characterIn(rebooted.doc, 'char-1')!.rotation[1]).toBe(0.77);
    expect(await get(projectDocKey(firstId))).toEqual(e2eOverride);
  });

  it('countSceneSubjects ignores groups and syncActiveProject updates doc, count, and thumbnail', async () => {
    const { activeId } = await bootProjects();

    const doc = createDefaultDoc();
    const grp: GroupObject = {
      kind: 'group',
      id: 'grp-1',
      name: 'Group 1',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
      locked: false,
    };
    doc.objects['grp-1'] = grp;
    doc.order.push('grp-1');
    characterIn(doc, 'char-1')!.rotation = [0, 1.5, 0];

    expect(countSceneSubjects(doc)).toBe(1);

    await syncActiveProject(doc, 'data:image/png;base64,abc');

    const meta = useProjects.getState().projects.find((p) => p.id === activeId)!;
    expect(meta.objectCount).toBe(1);
    expect(meta.thumbnail).toBe('data:image/png;base64,abc');
    expect(await get(projectDocKey(activeId))).toEqual(doc);
  });

  it('createProject and switchProject isolate scenes and mirror to autosave:v1', async () => {
    const boot = await bootProjects();
    const p1Doc = createDefaultDoc();
    characterIn(p1Doc, 'char-1')!.rotation = [0, 0.3, 0];
    await syncActiveProject(p1Doc);

    const p2 = await createProject('Second Scene');
    expect(useProjects.getState().activeId).toBe(p2.meta.id);
    expect(useProjects.getState().projects).toHaveLength(2);
    expect(characterIn(p2.doc, 'char-1')!.rotation[1]).toBe(0);
    expect(await get(AUTOSAVE_KEY)).toEqual(p2.doc);

    const switched = await switchProject(boot.activeId);
    expect(switched).not.toBeNull();
    expect(characterIn(switched!, 'char-1')!.rotation[1]).toBe(0.3);
    expect(useProjects.getState().activeId).toBe(boot.activeId);
    expect(await get(AUTOSAVE_KEY)).toEqual(p1Doc);
  });

  it('duplicateProject clones doc and handles MAX_PROJECTS cap without crashing', async () => {
    const boot = await bootProjects();
    const dup = await duplicateProject(boot.activeId);
    expect(dup).not.toBeNull();
    expect(dup!.meta.name).toBe('Untitled Scene Copy');
    expect(dup!.meta.id).not.toBe(boot.activeId);

    // Fill to MAX_PROJECTS and duplicate one more
    const many = Array.from({ length: MAX_PROJECTS }, (_, i) => ({
      id: `p-${i}`,
      name: `Project ${i}`,
      createdAt: i,
      updatedAt: i,
      objectCount: 1,
      thumbnail: null,
    }));
    useProjects.setState({ projects: many, activeId: 'p-0', loaded: true });
    await set(projectDocKey('p-0'), createDefaultDoc());

    const overCap = await duplicateProject('p-0');
    expect(overCap).not.toBeNull();
    expect(useProjects.getState().projects).toHaveLength(MAX_PROJECTS);
  });

  it('renameProject trims/clamps to MAX_PROJECT_NAME and falls back to Untitled Scene', async () => {
    const boot = await bootProjects();

    const renamed = await renameProject(boot.activeId, '   ');
    expect(renamed?.name).toBe('Untitled Scene');

    const longName = 'A'.repeat(MAX_PROJECT_NAME + 20);
    const clamped = await renameProject(boot.activeId, longName);
    expect(clamped?.name).toHaveLength(MAX_PROJECT_NAME);
  });

  it('deleteProject switches on active delete and creates fresh scene when deleting last project', async () => {
    const boot = await bootProjects();
    const p2 = await createProject('To Keep');

    // Delete non-active project (boot.activeId)
    const delNonActive = await deleteProject(boot.activeId);
    expect(delNonActive.nextActiveId).toBe(p2.meta.id);
    expect(delNonActive.nextDoc).toBeNull();
    expect(useProjects.getState().projects).toHaveLength(1);

    // Delete the LAST remaining project -> creates fresh scene cleanly
    const delLast = await deleteProject(p2.meta.id);
    expect(delLast.nextActiveId).not.toBe(p2.meta.id);
    expect(delLast.nextDoc).not.toBeNull();
    expect(useProjects.getState().projects).toHaveLength(1);
    expect(useProjects.getState().activeId).toBe(delLast.nextActiveId);
    expect(await get(AUTOSAVE_KEY)).toEqual(delLast.nextDoc);
    expect(await get(PROJECTS_INDEX_KEY)).toHaveLength(1);
  });

  it('importProject creates a new project without overwriting existing work', async () => {
    const boot = await bootProjects();
    const existingDoc = createDefaultDoc();
    characterIn(existingDoc, 'char-1')!.rotation = [0, 1.1, 0];
    await syncActiveProject(existingDoc);

    const importedDoc = createDefaultDoc();
    characterIn(importedDoc, 'char-1')!.rotation = [0, 2.2, 0];

    const imported = await importProject({
      doc: importedDoc,
      name: 'Imported Pose',
      thumbnail: 'data:image/png;base64,xyz',
    });

    expect(imported.meta.id).not.toBe(boot.activeId);
    expect(useProjects.getState().projects).toHaveLength(2);
    expect(useProjects.getState().activeId).toBe(imported.meta.id);
    expect(await get(AUTOSAVE_KEY)).toEqual(importedDoc);
    expect(characterIn((await get(projectDocKey(boot.activeId)))!, 'char-1')!.rotation[1]).toBe(1.1);
  });

  it('startAutosave onSaved callback mirrors flushed edits into active project', async () => {
    const { activeId } = await bootProjects();
    const onSaved = vi.fn((doc) => {
      void syncActiveProject(doc);
    });
    handle = startAutosave(useScene, { onSaved });

    useScene.getState().edit((d) => {
      characterIn(d, 'char-1')!.rotation = [0, 0.9, 0];
    });
    await handle.flush();

    expect(onSaved).toHaveBeenCalledTimes(1);
    await new Promise((r) => setTimeout(r, 20));
    const saved = await get(projectDocKey(activeId));
    expect(characterIn(saved, 'char-1')!.rotation[1]).toBe(0.9);
  });
});
