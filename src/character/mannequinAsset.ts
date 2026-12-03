import * as THREE from 'three';
import { quietOnUnload } from '../lifecycle';
import { loadMakeHuman, type EngineBody, type MhEngine } from '../makehuman/client';
import { buildBones } from '../makehuman/skeleton';
import { VRM_TO_GAME_ENGINE } from '../makehuman/vrmBones';
import type { HumanBone } from '../rig/humanBones';
import { notify } from '../ui/notify';
import { captureBindData, type BindData, type BodyShape, type RigManifest } from './applyBody';

/**
 * The built-in figure is MakeHuman's own body (MPFB 2 engine port, src/makehuman/), skinned to the
 * MPFB game_engine skeleton. VRM bone names map onto it exactly as they did for the old GLB.
 */
export const MANNEQUIN_RIG: RigManifest = { version: 1, bones: VRM_TO_GAME_ENGINE };

export interface MannequinInstance {
  /** Figure root; the style's `rootScale` is applied here. */
  root: THREE.Object3D;
  mesh: THREE.SkinnedMesh;
  skeleton: THREE.Skeleton;
  bind: BindData;
  boneByHuman: Map<HumanBone, THREE.Bone>;
}

export function createMannequinMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: '#b9b4ad', roughness: 0.85, metalness: 0 });
}

const baseGeometries = new WeakMap<MhEngine, THREE.BufferGeometry>();

/** The neutral (MPFB default) body as shared, read-only bind geometry. */
function baseGeometry(engine: MhEngine): THREE.BufferGeometry {
  let g = baseGeometries.get(engine);
  if (g) return g;
  const { topology: t, neutral } = engine;
  g = new THREE.BufferGeometry();
  g.setIndex(new THREE.BufferAttribute(t.index, 1));
  g.setAttribute('position', new THREE.BufferAttribute(neutral.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(neutral.normals, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(t.skinIndex, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(t.skinWeight, 4));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  baseGeometries.set(engine, g);
  return g;
}

/** A new figure with its own skeleton, material, geometry and bind data, at the neutral body. */
export function createMannequinInstance(engine: MhEngine): MannequinInstance {
  const { topology: t, neutral } = engine;
  const root = new THREE.Group();
  root.name = 'mannequin';
  const { bones, roots } = buildBones(t.boneOrder, t.parents, neutral.matrices);
  for (const r of roots) root.add(r);
  const mesh = new THREE.SkinnedMesh(baseGeometry(engine), createMannequinMaterial());
  mesh.name = 'body';
  root.add(mesh);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  mesh.bind(skeleton, mesh.matrixWorld);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false; // skinned bounds are stale once posed

  const byName = new Map(bones.map((b) => [b.name, b]));
  const boneByHuman = new Map<HumanBone, THREE.Bone>();
  for (const [human, node] of Object.entries(MANNEQUIN_RIG.bones) as [HumanBone, string][]) {
    const bone = byName.get(node);
    if (bone) boneByHuman.set(human, bone);
  }
  const bind = captureBindData(root, skeleton, [mesh]);
  return { root, mesh, skeleton, bind, boneByHuman };
}

/** An engine result as the body shape applyBody bakes (bone order = skeleton order). */
export function toBodyShape(key: string, r: EngineBody): BodyShape {
  return { key, positions: r.positions, normals: r.normals, heads: r.heads, mhPositions: r.mhPositions };
}

export const MANNEQUIN_LOAD_ERROR = "Couldn't load the mannequin — check your connection and reload.";

let loadPromise: Promise<MhEngine> | undefined;

/**
 * Starts (once) the MakeHuman engine and its neutral body. A failure is reported once and not
 * cached: the next call tries again. A load aborted by the page unloading reports nothing.
 */
export function loadMannequin(): Promise<MhEngine> {
  if (!loadPromise) {
    const p = quietOnUnload(loadMakeHuman(), (err: unknown) => {
      console.error('RipplePose: the MakeHuman engine failed to load.', err);
      notify(MANNEQUIN_LOAD_ERROR);
    });
    loadPromise = p;
    p.catch(() => {
      if (loadPromise === p) loadPromise = undefined;
    });
  }
  return loadPromise;
}
