import * as THREE from 'three';
import type { BodyParams, Quat, Vec3 } from '../doc/types';
import type { HumanBone } from '../rig/humanBones';
import { MORPH_NAMES, bodyToMorphWeights, bodyToProportions, type MorphName } from './bodyParams';

/** Contract of `public/models/mannequin.rig.json` (see scripts/assets/README.md). */
export interface RigManifest {
  version: 1;
  /** HumanBone → glTF node name. Optional bones may be absent. */
  bones: Partial<Record<HumanBone, string>>;
  morphs: MorphName[];
  /** Bone-head deltas at weight 1, in the model's bind space (metres, Y-up). Missing = no move. */
  jointOffsets: Partial<Record<MorphName, Partial<Record<HumanBone, Vec3>>>>;
}

/** Captured once per instance, before any body or pose is applied. */
export interface BindData {
  restPositions: Map<THREE.Bone, THREE.Vector3>;
  restQuats: Map<THREE.Bone, THREE.Quaternion>;
  /** Model root (the GLB scene root): `rootScale` is set here; jointOffsets are in its space. */
  root: THREE.Object3D;
  /** Skinned meshes bound to the skeleton; their morph weights and bind matrices are updated. */
  meshes: THREE.SkinnedMesh[];
  /** Maps a model-space delta into each bone's parent's local space (inverse of the parent's rest linear part). */
  toParentLocal: Map<THREE.Bone, THREE.Matrix3>;
}

/** Their local positions are scaled by `limbLength`. */
export const LIMB_BONES: readonly HumanBone[] = [
  'leftUpperArm', 'leftLowerArm', 'leftHand',
  'rightUpperArm', 'rightLowerArm', 'rightHand',
  'leftUpperLeg', 'leftLowerLeg', 'leftFoot',
  'rightUpperLeg', 'rightLowerLeg', 'rightFoot',
];

/** Their local positions are scaled by `torsoLength`. */
export const TORSO_BONES: readonly HumanBone[] = ['spine', 'chest', 'upperChest', 'neck'];

const LEG_CHAIN_FEET: readonly HumanBone[] = ['leftFoot', 'rightFoot'];

export function captureBindData(
  root: THREE.Object3D,
  skel: THREE.Skeleton,
  meshes: THREE.SkinnedMesh[],
): BindData {
  root.updateWorldMatrix(true, true);
  const rootInv = root.matrixWorld.clone().invert();
  const restPositions = new Map<THREE.Bone, THREE.Vector3>();
  const restQuats = new Map<THREE.Bone, THREE.Quaternion>();
  const toParentLocal = new Map<THREE.Bone, THREE.Matrix3>();
  const m = new THREE.Matrix4();
  for (const bone of skel.bones) {
    restPositions.set(bone, bone.position.clone());
    restQuats.set(bone, bone.quaternion.clone());
    if (bone.parent) m.multiplyMatrices(rootInv, bone.parent.matrixWorld);
    else m.identity();
    toParentLocal.set(bone, new THREE.Matrix3().setFromMatrix4(m).invert());
  }
  return { restPositions, restQuats, root, meshes, toParentLocal };
}

interface BodyState {
  manifest: RigManifest;
  /** Morph-weight key of the last re-bind. */
  key: string;
  humans: Map<HumanBone, THREE.Bone>;
  /** Local positions after joint offsets (steps 1–2), the base for proportions. */
  rebound: Map<THREE.Bone, THREE.Vector3>;
  /** Hips height above the ankles in model space at the last re-bind, for re-grounding. */
  legSpan: number;
}

const states = new WeakMap<BindData, BodyState>();
const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
const tmpM = new THREE.Matrix4();

function resolveBones(skel: THREE.Skeleton, manifest: RigManifest): Map<HumanBone, THREE.Bone> {
  const byName = new Map(skel.bones.map((b) => [b.name, b]));
  const out = new Map<HumanBone, THREE.Bone>();
  for (const [human, node] of Object.entries(manifest.bones) as [HumanBone, string][]) {
    const bone = byName.get(node);
    if (bone) out.set(human, bone);
  }
  return out;
}

function rebind(
  skel: THREE.Skeleton,
  bind: BindData,
  st: BodyState,
  weights: Record<MorphName, number>,
): void {
  const humanOf = new Map<THREE.Bone, HumanBone>();
  for (const [h, b] of st.humans) humanOf.set(b, h);

  // Model-space delta of every bone head. Unmapped bones ride rigidly with their parent.
  const deltas = new Map<THREE.Bone, THREE.Vector3>();
  const deltaOf = (bone: THREE.Bone): THREE.Vector3 => {
    let d = deltas.get(bone);
    if (d) return d;
    const human = humanOf.get(bone);
    if (human) {
      d = new THREE.Vector3();
      for (const morph of MORPH_NAMES) {
        const w = weights[morph];
        const off = w ? st.manifest.jointOffsets[morph]?.[human] : undefined;
        if (off) d.add(tmpV.set(off[0], off[1], off[2]).multiplyScalar(w));
      }
    } else {
      const parent = bone.parent as THREE.Bone | null;
      d = parent && bind.restPositions.has(parent) ? deltaOf(parent).clone() : new THREE.Vector3();
    }
    deltas.set(bone, d);
    return d;
  };

  // Step 1: rest pose + joint offsets, each relative to its parent's own offset.
  for (const bone of skel.bones) {
    const parent = bone.parent as THREE.Bone | null;
    const rel = deltaOf(bone).clone();
    if (parent && bind.restPositions.has(parent)) rel.sub(deltaOf(parent));
    rel.applyMatrix3(bind.toParentLocal.get(bone)!);
    const pos = bind.restPositions.get(bone)!.clone().add(rel);
    st.rebound.set(bone, pos);
    bone.position.copy(pos);
  }

  // Step 2: re-bind so the morphed skin and the moved joints agree.
  bind.root.updateWorldMatrix(true, true);
  skel.calculateInverses();
  for (const mesh of bind.meshes) {
    mesh.updateWorldMatrix(false, false);
    mesh.bindMatrix.copy(mesh.matrixWorld);
    mesh.bindMatrixInverse.copy(mesh.matrixWorld).invert();
    const dict = mesh.morphTargetDictionary;
    const infl = mesh.morphTargetInfluences;
    if (dict && infl) for (const morph of MORPH_NAMES) if (dict[morph] !== undefined) infl[dict[morph]] = weights[morph];
  }

  // Hips-to-ankle height, used to keep the feet on the ground when legs shrink or grow.
  const hips = st.humans.get('hips');
  const feet = LEG_CHAIN_FEET.map((f) => st.humans.get(f)).filter((b): b is THREE.Bone => !!b);
  st.legSpan = 0;
  if (hips && feet.length) {
    const rootInv = tmpM.copy(bind.root.matrixWorld).invert();
    const hipsY = tmpV.setFromMatrixPosition(hips.matrixWorld).applyMatrix4(rootInv).y;
    let footY = 0;
    for (const f of feet) footY += tmpV.setFromMatrixPosition(f.matrixWorld).applyMatrix4(rootInv).y;
    st.legSpan = hipsY - footY / feet.length;
  }
}

/**
 * Applies body sliders and a pose to a skeleton. Order:
 * 1. rest quats + rest positions + joint offsets (parent space),
 * 2. world update + re-bind (only when the morph weights change),
 * 3. limb/torso local-position scaling, head and root scale (stretches the skin, no re-bind),
 * 4. pose quats: `bone.quaternion = restQuat * poseQuat`.
 */
export function applyBody(
  skel: THREE.Skeleton,
  bind: BindData,
  manifest: RigManifest,
  b: BodyParams,
  pose: Partial<Record<HumanBone, Quat>>,
): void {
  let st = states.get(bind);
  if (!st || st.manifest !== manifest) {
    st = { manifest, key: '', humans: resolveBones(skel, manifest), rebound: new Map(), legSpan: 0 };
    states.set(bind, st);
  }

  for (const bone of skel.bones) {
    bone.quaternion.copy(bind.restQuats.get(bone)!);
    bone.scale.set(1, 1, 1);
  }

  const weights = bodyToMorphWeights(b);
  const key = MORPH_NAMES.map((m) => weights[m]).join(',');
  if (key !== st.key) {
    rebind(skel, bind, st, weights);
    st.key = key;
  } else {
    for (const bone of skel.bones) bone.position.copy(st.rebound.get(bone)!);
  }

  // Step 3: stylised proportions.
  const p = bodyToProportions(b);
  for (const name of LIMB_BONES) st.humans.get(name)?.position.multiplyScalar(p.limbLength);
  for (const name of TORSO_BONES) st.humans.get(name)?.position.multiplyScalar(p.torsoLength);
  st.humans.get('head')?.scale.setScalar(p.headScale);
  const hips = st.humans.get('hips');
  if (hips && st.legSpan && p.limbLength !== 1) {
    // The whole hips→ankle chain scaled by limbLength, so lower the hips by what the legs lost.
    tmpV.set(0, -(1 - p.limbLength) * st.legSpan, 0).applyMatrix3(bind.toParentLocal.get(hips)!);
    hips.position.add(tmpV);
  }
  bind.root.scale.setScalar(p.rootScale);

  // Step 4: pose.
  for (const [human, q] of Object.entries(pose) as [HumanBone, Quat | undefined][]) {
    const bone = q && st.humans.get(human);
    if (bone) bone.quaternion.multiply(tmpQ.set(q[0], q[1], q[2], q[3]).normalize());
  }

  bind.root.updateMatrixWorld(true);
}
