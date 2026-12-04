import { use, useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { worldMatrix } from '../doc/objectOps';
import { useScene } from '../store/sceneStore';
import type { HumanBone } from '../rig/humanBones';
import type { SkeletonRetarget } from '../rig/skeletonRetarget';
import { characterIn, type SceneObject } from '../doc/types';
import { DEFAULT_BODY, DEFAULT_CLOTHING, DEFAULT_HAIR_COLOR, DEFAULT_WEARABLES, defaultHairForGender } from '../doc/defaults';
import { bodyShapeKey, bodyToInput, expressionKey } from '../makehuman/body';
import { expressionFor } from '../makehuman/face';
import { cancelBody, recordMainThread, requestBody } from '../makehuman/client';
import { applyBody, type BindData, type BodyShape } from './applyBody';
import {
  buildWardrobeInstance,
  disposeWardrobeGroup,
  hasAnyWardrobeItems,
  refitWardrobeInstance,
  syncWardrobeBindMatrix,
  updateWardrobeColors,
  type WardrobeColors,
  type WardrobeInstance,
  type WardrobeSelection,
  maskedBodyIndex,
} from './mhWardrobe';
import { MANNEQUIN_RIG, createMannequinInstance, loadMannequin, toBodyShape, type MannequinInstance } from './mannequinAsset';

export interface CharacterRig {
  root: THREE.Object3D;
  mesh: THREE.SkinnedMesh;
  skeleton: THREE.Skeleton;
  boneByHuman: Partial<Record<HumanBone, THREE.Bone>>;
  bind?: BindData;
  rootScale: number;
  footSoleOffset: number;
  meshes?: THREE.SkinnedMesh[];
  retarget?: SkeletonRetarget;
  primarySkinnedMesh?: THREE.SkinnedMesh;
}

/** Mounted character rigs by object id; set on mount, cleared on unmount. */
const registry = new Map<string, CharacterRig>();
/** Mounted character root objects by object id for surface raycasting. */
const characterMeshRegistry = new Map<string, THREE.Object3D>();

/** Bumps whenever a mounted skeleton is (re)posed, mounted or unmounted. */
let skeletonVersion = 0;
/** Lets per-frame overlays skip work when no joint can have moved. */
export const getSkeletonVersion = (): number => skeletonVersion;
/** Explicitly marks mounted skeletons dirty (used by CustomCharacter & weight-paint test bend). */
export function bumpSkeletonVersion(): void {
  skeletonVersion++;
}

/** Registers a mounted character rig (built-in mannequin or custom character). */
export function registerCharacterRig(id: string, rig: CharacterRig): void {
  registry.set(id, rig);
  characterMeshRegistry.set(id, rig.root);
  skeletonVersion++;
}

/** Unregisters a mounted character rig; if `root` is provided, only unregisters if it matches. */
export function unregisterCharacterRig(id: string, root?: THREE.Object3D): void {
  const cur = registry.get(id);
  if (!cur) return;
  if (root && cur.root !== root) return;
  registry.delete(id);
  if (characterMeshRegistry.get(id) === cur.root) {
    characterMeshRegistry.delete(id);
  }
  skeletonVersion++;
}

/** Returns all currently mounted character roots for direct surface raycasting. */
export function getCharacterMeshes(): Array<{ objectId: string; root: THREE.Object3D }> {
  const out: Array<{ objectId: string; root: THREE.Object3D }> = [];
  for (const [objectId, root] of characterMeshRegistry) {
    out.push({ objectId, root });
  }
  return out;
}

export interface JointScreenPoint {
  bone: HumanBone;
  /** CSS px from the left of the canvas. */
  x: number;
  /** CSS px from the top of the canvas. */
  y: number;
  /** Distance in front of the camera along its view axis (world units); negative = behind. */
  depth: number;
}

const tmpWorld = new THREE.Vector3();
const tmpView = new THREE.Vector3();
const tmpPos = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpScale = new THREE.Vector3();
const tmpMat = new THREE.Matrix4();
const tmpBox = new THREE.Box3();

/**
 * Projects every mapped bone of a mounted character to canvas CSS pixels. Pass `out` to reuse its
 * array and point objects (per-frame callers); it is resized to fit.
 */
export function getJointScreenPoints(
  objectId: string,
  camera: THREE.Camera,
  size: { width: number; height: number },
  out: JointScreenPoint[] = [],
): JointScreenPoint[] {
  const rig = registry.get(objectId);
  if (!rig) {
    out.length = 0;
    return out;
  }
  camera.updateMatrixWorld();
  let i = 0;
  for (const [bone, b] of Object.entries(rig.boneByHuman) as [HumanBone, THREE.Bone | undefined][]) {
    if (!b) continue;
    b.getWorldPosition(tmpWorld);
    tmpView.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
    tmpWorld.project(camera);
    const p = out[i] ?? (out[i] = { bone, x: 0, y: 0, depth: 0 });
    p.bone = bone;
    p.x = ((tmpWorld.x + 1) / 2) * size.width;
    p.y = ((1 - tmpWorld.y) / 2) * size.height;
    p.depth = -tmpView.z;
    i++;
  }
  out.length = i;
  return out;
}

/** The live bone object for a mapped joint of a mounted character, or null. */
export function getJointObject(objectId: string, bone: HumanBone): THREE.Bone | null {
  return registry.get(objectId)?.boneByHuman[bone] ?? null;
}

/** World-space bounds of a mounted character as currently posed; false if it isn't mounted. */
export function getCharacterBounds(objectId: string, out: THREE.Box3): boolean {
  const rig = registry.get(objectId);
  if (!rig) return false;
  const meshes = rig.meshes && rig.meshes.length > 0 ? rig.meshes : rig.mesh ? [rig.mesh] : [];
  if (meshes.length > 0) {
    out.makeEmpty();
    for (const m of meshes) {
      m.updateWorldMatrix(true, false);
      m.computeBoundingBox(); // skinned + morphed vertices, in mesh space
      if (m.boundingBox) {
        tmpBox.copy(m.boundingBox).applyMatrix4(m.matrixWorld);
        out.union(tmpBox);
      }
    }
    if (!out.isEmpty()) return true;
  }
  rig.root.updateWorldMatrix(true, true);
  out.setFromObject(rig.root);
  return !out.isEmpty();
}

/** Read-only rig accessor for IK and viewport drag modules, or null if not mounted. */
export function getCharacterRig(objectId: string): CharacterRig | null {
  return registry.get(objectId) ?? null;
}

/** The skinned mannequin for one character object, driven by its body sliders and pose. */
export function Mannequin({ objectId }: { objectId: string }) {
  const engine = use(loadMannequin());
  const manifest = MANNEQUIN_RIG;
  // Created (and disposed) in an effect so StrictMode's double mount never shares or leaks an instance.
  const [inst, setInst] = useState<MannequinInstance | null>(null);
  useLayoutEffect(() => {
    const created = createMannequinInstance(engine);
    setInst(created);
    return () => {
      (created.mesh.material as THREE.Material).dispose();
      created.mesh.geometry.dispose();
      created.skeleton.dispose();
      setInst((cur) => (cur === created ? null : cur));
    };
  }, [engine]);
  const rigMetricsRef = useRef({ rootScale: 1, footSoleOffset: 0 });
  const wardrobeRef = useRef<WardrobeInstance | null>(null);
  const lastFittedInstRef = useRef<MannequinInstance | null>(null);
  const groupRef = useRef<THREE.Group>(null);
  const obj = useScene((s) => characterIn(s.doc, objectId));
  const body = obj?.body;
  const pose = obj?.pose;
  const poseRootOffset = obj?.poseRootOffset;
  const clothing = obj?.clothing ?? DEFAULT_CLOTHING;
  const hair = obj?.hair ?? defaultHairForGender(body?.gender ?? 0.5);
  const wearables = obj?.wearables ?? DEFAULT_WEARABLES;
  // The MakeHuman shape comes from the engine worker; until it arrives the figure keeps its last
  // shape (the neutral body at first). Posing never asks the engine for anything.
  // The expression (MakeHuman face units) is part of the shape: the engine adds it on top.
  const expression = obj?.expression;
  const shapeKey = body ? bodyShapeKey(body) + expressionKey(expression) : '';
  const neutralKey = useRef(bodyShapeKey(DEFAULT_BODY));
  const [shape, setShape] = useState<BodyShape>(() => toBodyShape(neutralKey.current, engine.neutral));
  const bodyRef = useRef(body);
  bodyRef.current = body;
  const expressionRef = useRef(expression);
  expressionRef.current = expression;
  useEffect(() => {
    const b = bodyRef.current;
    if (!b || shapeKey === shape.key) return;
    if (shapeKey === neutralKey.current) {
      setShape(toBodyShape(shapeKey, engine.neutral));
      return;
    }
    const e = expressionRef.current;
    const input = { ...bodyToInput(b), ...(e ? { expression: expressionFor(e.preset, e.amount) } : {}) };
    requestBody(objectId, input, (r) => setShape(toBodyShape(shapeKey, r)));
  }, [objectId, engine, shapeKey, shape.key]);
  useEffect(() => () => cancelBody(objectId), [objectId]);
  const shoes = clothing.shoes ?? 'none';
  const wardrobeSlotsKey = `${clothing.top}|${clothing.bottom}|${shoes}|${clothing.outer}|${hair.style}|${wearables.hat ? 1 : 0}|${wearables.glasses ? 1 : 0}|${clothing.held ?? 'none'}`;
  const wardrobeColors: WardrobeColors = {
    clothing: clothing.color,
    shoes: clothing.shoesColor ?? DEFAULT_CLOTHING.shoesColor!,
    hair: hair.color || DEFAULT_HAIR_COLOR,
    hat: wearables.hatColor ?? DEFAULT_WEARABLES.hatColor ?? '#363940',
    glasses: wearables.glassesColor ?? DEFAULT_WEARABLES.glassesColor ?? '#1f2228',
  };
  const wardrobeColorsRef = useRef<WardrobeColors>(wardrobeColors);
  wardrobeColorsRef.current = wardrobeColors;
  const shapeRef = useRef(shape);
  shapeRef.current = shape;
  /** The body's complete triangle list; garments hide parts of it (MPFB delete groups). */
  const fullIndexRef = useRef<{ inst: MannequinInstance; index: Uint32Array } | null>(null);
  const maskBody = (i: MannequinInstance, hidden: ReadonlySet<number>) => {
    if (fullIndexRef.current?.inst !== i) fullIndexRef.current = { inst: i, index: Uint32Array.from(i.mesh.geometry.index!.array) };
    i.mesh.geometry.setIndex(new THREE.BufferAttribute(maskedBodyIndex(fullIndexRef.current.index, engine.topology.renderToMh, hidden), 1));
  };
  const parentChainKey = useScene((s) => {
    const parts: string[] = [];
    let cur: SceneObject | undefined = s.doc.objects[objectId];
    while (cur) {
      parts.push(`${cur.id}:${cur.position.join(',')}:${cur.rotation.join(',')}:${cur.scale.join(',')}`);
      cur = cur.parentId ? s.doc.objects[cur.parentId] : undefined;
    }
    return parts.join('|');
  });

  useLayoutEffect(() => {
    const grp = groupRef.current;
    if (!inst || !grp) return;
    grp.userData.sceneObjectId = objectId;
    grp.userData.lookRole = 'subject';
    const m = worldMatrix(useScene.getState().doc, objectId, tmpMat);
    if (m) {
      m.decompose(tmpPos, tmpQuat, tmpScale);
      grp.position.copy(tmpPos);
      grp.quaternion.copy(tmpQuat);
      grp.scale.copy(tmpScale);
      grp.updateMatrixWorld(true);
      skeletonVersion++;
    }
  }, [objectId, inst, parentChainKey]);

  useLayoutEffect(() => {
    if (inst && body && pose) {
      const t0 = performance.now();
      const metrics = applyBody(inst.skeleton, inst.bind, manifest, body, pose, poseRootOffset, shape);
      const t1 = performance.now();
      rigMetricsRef.current = metrics;
      if (lastFittedInstRef.current !== inst || metrics.rebaked) {
        lastFittedInstRef.current = inst;
        refitWardrobeInstance(wardrobeRef.current, inst.mesh, { mhPositions: shape.mhPositions, bind: inst.bind });
      } else {
        syncWardrobeBindMatrix(wardrobeRef.current, inst.mesh);
      }
      if (metrics.rebaked) recordMainThread(t1 - t0, performance.now() - t1);
      const entry = registry.get(objectId);
      if (entry && entry.skeleton === inst.skeleton) {
        entry.rootScale = metrics.rootScale;
        entry.footSoleOffset = metrics.footSoleOffset;
      }
      skeletonVersion++;
    }
  }, [objectId, inst, manifest, body, pose, poseRootOffset, shape]);

  useEffect(() => {
    return () => {
      const prev = wardrobeRef.current;
      if (prev) {
        prev.group.removeFromParent();
        disposeWardrobeGroup(prev.group);
        wardrobeRef.current = null;
      }
      if (inst) maskBody(inst, new Set());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [objectId, inst]);

  useEffect(() => {
    if (!inst) return;
    const selection: WardrobeSelection = {
      top: clothing.top,
      bottom: clothing.bottom,
      shoes,
      outer: clothing.outer,
      hair: hair.style,
      hat: wearables.hat,
      glasses: wearables.glasses,
      held: clothing.held ?? 'none',
    };

    if (!hasAnyWardrobeItems(selection)) {
      const prev = wardrobeRef.current;
      if (prev) {
        prev.group.removeFromParent();
        disposeWardrobeGroup(prev.group);
        wardrobeRef.current = null;
      }
      maskBody(inst, new Set());
      const entry = registry.get(objectId);
      if (entry && entry.skeleton === inst.skeleton) {
        entry.meshes = [inst.mesh];
      }
      skeletonVersion++;
      return;
    }

    let cancelled = false;
    const ctx = () => ({ mhPositions: shapeRef.current.mhPositions, bind: inst.bind });

    void buildWardrobeInstance(inst.mesh, selection, wardrobeColorsRef.current, ctx(), objectId)
      .then((built) => {
        if (cancelled) {
          disposeWardrobeGroup(built.group);
          return;
        }
        try {
          updateWardrobeColors(built, wardrobeColorsRef.current);
          refitWardrobeInstance(built, inst.mesh, ctx());
        } catch {
          disposeWardrobeGroup(built.group);
          return;
        }
        const prev = wardrobeRef.current;
        if (prev) {
          prev.group.removeFromParent();
          disposeWardrobeGroup(prev.group);
        }
        const parent = inst.mesh.parent ?? inst.root;
        built.group.position.copy(inst.mesh.position);
        built.group.quaternion.copy(inst.mesh.quaternion);
        built.group.scale.copy(inst.mesh.scale);
        parent.add(built.group);
        wardrobeRef.current = built;
        maskBody(inst, built.hidden);
        lastFittedInstRef.current = inst;
        const entry = registry.get(objectId);
        if (entry && entry.skeleton === inst.skeleton) {
          entry.meshes = [inst.mesh, ...built.meshes];
        }
        skeletonVersion++;
      })
      .catch(() => {
        /* swallow load failure cleanly */
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [objectId, inst, wardrobeSlotsKey]);

  useLayoutEffect(() => {
    if (!inst) return;
    updateWardrobeColors(wardrobeRef.current, wardrobeColorsRef.current);
  }, [inst, wardrobeColors.clothing, wardrobeColors.hair, wardrobeColors.hat, wardrobeColors.glasses]);

  useEffect(() => {
    if (!inst) return;
    const boneByHumanRecord = Object.fromEntries(inst.boneByHuman) as Partial<Record<HumanBone, THREE.Bone>>;
    registerCharacterRig(objectId, {
      root: inst.root,
      mesh: inst.mesh,
      skeleton: inst.skeleton,
      boneByHuman: boneByHumanRecord,
      bind: inst.bind,
      rootScale: rigMetricsRef.current.rootScale,
      footSoleOffset: rigMetricsRef.current.footSoleOffset,
      meshes: [inst.mesh, ...(wardrobeRef.current?.meshes ?? [])],
    });
    return () => {
      unregisterCharacterRig(objectId, inst.root);
    };
  }, [objectId, inst]);

  if (!obj || !inst) return null;
  return (
    <group ref={groupRef}>
      <primitive object={inst.root} />
    </group>
  );
}
