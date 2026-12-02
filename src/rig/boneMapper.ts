import * as THREE from 'three';
import type { BoneMapResult, RigSourceKind, VrmExtensionData } from '../import/types';
import type { HumanBone } from './humanBones';

const FINGER_BONES: ReadonlySet<HumanBone> = new Set<HumanBone>([
  'leftThumbMetacarpal', 'leftThumbProximal', 'leftThumbDistal',
  'leftIndexProximal', 'leftIndexIntermediate', 'leftIndexDistal',
  'leftMiddleProximal', 'leftMiddleIntermediate', 'leftMiddleDistal',
  'leftRingProximal', 'leftRingIntermediate', 'leftRingDistal',
  'leftLittleProximal', 'leftLittleIntermediate', 'leftLittleDistal',
  'rightThumbMetacarpal', 'rightThumbProximal', 'rightThumbDistal',
  'rightIndexProximal', 'rightIndexIntermediate', 'rightIndexDistal',
  'rightMiddleProximal', 'rightMiddleIntermediate', 'rightMiddleDistal',
  'rightRingProximal', 'rightRingIntermediate', 'rightRingDistal',
  'rightLittleProximal', 'rightLittleIntermediate', 'rightLittleDistal',
]);

const VRM0_THUMB_REMAP: Record<string, HumanBone> = {
  leftThumbProximal: 'leftThumbMetacarpal',
  leftThumbIntermediate: 'leftThumbProximal',
  leftThumbDistal: 'leftThumbDistal',
  rightThumbProximal: 'rightThumbMetacarpal',
  rightThumbIntermediate: 'rightThumbProximal',
  rightThumbDistal: 'rightThumbDistal',
};

function isDescendantOf(node: THREE.Object3D, ancestor: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = node.parent;
  while (cur) {
    if (cur === ancestor) return true;
    cur = cur.parent;
  }
  return false;
}

function collectBones(root: THREE.Object3D): THREE.Bone[] {
  const bones: THREE.Bone[] = [];
  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      bones.push(obj as THREE.Bone);
    }
  });
  return bones;
}

function computeResult(
  rigSource: Exclude<RigSourceKind, 'autorig'> | null,
  bones: Partial<Record<HumanBone, THREE.Bone>>,
): BoneMapResult {
  const mappedBoneCount = Object.keys(bones).length;
  let fingerCount = 0;
  for (const key of Object.keys(bones) as HumanBone[]) {
    if (FINGER_BONES.has(key)) fingerCount++;
  }
  const hasFingers = fingerCount >= 6;
  const isHumanoid = Boolean(
    bones.hips &&
      (bones.spine || bones.chest || bones.head) &&
      bones.leftUpperArm &&
      bones.leftLowerArm &&
      bones.rightUpperArm &&
      bones.rightLowerArm &&
      bones.leftUpperLeg &&
      bones.leftLowerLeg &&
      bones.rightUpperLeg &&
      bones.rightLowerLeg,
  );
  return {
    rigSource: isHumanoid ? rigSource : mappedBoneCount > 0 ? rigSource : null,
    bones,
    mappedBoneCount,
    hasFingers,
    isHumanoid,
  };
}

function mapVrmBones(
  vrm: VrmExtensionData,
  rigSource: 'vrm1' | 'vrm0',
): BoneMapResult {
  const bones: Partial<Record<HumanBone, THREE.Bone>> = {};
  const used = new Set<THREE.Bone>();
  const entries = Object.entries(vrm.humanBones) as [string, THREE.Object3D | undefined][];

  for (const [rawKey, obj] of entries) {
    if (!obj || !(obj as THREE.Bone).isBone) continue;
    const bone = obj as THREE.Bone;
    const targetKey = (rigSource === 'vrm0' && VRM0_THUMB_REMAP[rawKey])
      ? VRM0_THUMB_REMAP[rawKey]
      : (rawKey as HumanBone);
    if (!bones[targetKey] && !used.has(bone)) {
      bones[targetKey] = bone;
      used.add(bone);
    }
  }
  return computeResult(rigSource, bones);
}

type Side = 'left' | 'right' | null;

interface NormalizedBoneName {
  side: Side;
  core: string;
}

function detectHeuristicRigSource(bones: THREE.Bone[]): 'mixamo' | 'rigify' | 'generic' {
  for (const b of bones) {
    if (/mixamorig/i.test(b.name)) return 'mixamo';
  }
  for (const b of bones) {
    if (/^(DEF|ORG)-/i.test(b.name) || /\b(upper_arm|forearm|thigh|shin)\.[LR]\b/i.test(b.name)) {
      return 'rigify';
    }
  }
  return 'generic';
}

function normalizeBoneName(rawName: string): NormalizedBoneName {
  let name = rawName.trim();

  // Strip common namespaces & rig prefixes
  name = name.replace(/^mixamorig\d*:?/i, '');
  name = name.replace(/^(DEF|ORG|MCH)-/i, '');
  name = name.replace(/^ValveBiped\.Bip01_/i, '');
  name = name.replace(/^ValveBiped\./i, '');
  name = name.replace(/^Bip\d+_/i, '');
  name = name.replace(/^CC_Base_/i, '');
  name = name.replace(/^Armature[_|]/i, '');

  // VRoid J_Bip_L_ / J_Bip_R_ / J_Bip_C_
  let side: Side = null;
  const vroidMatch = name.match(/^J_Bip_([LRC])_(.+)$/i);
  if (vroidMatch) {
    const s = vroidMatch[1]!.toUpperCase();
    if (s === 'L') side = 'left';
    else if (s === 'R') side = 'right';
    name = vroidMatch[2]!;
  } else {
    name = name.replace(/^J_Bip_/i, '');
  }

  // Strip remaining generic namespace foo:bar
  const colonIdx = name.lastIndexOf(':');
  if (colonIdx >= 0) {
    name = name.slice(colonIdx + 1);
  }

  // Extract side from suffix (.L, _L, -L, .R, _R, -R, space L/R)
  if (!side) {
    const suffixMatch = name.match(/^(.+?)[._\-\s]([LR])$/i);
    if (suffixMatch) {
      side = suffixMatch[2]!.toUpperCase() === 'L' ? 'left' : 'right';
      name = suffixMatch[1]!;
    }
  }

  // Extract side from prefix (Left..., Right..., L_..., R_...)
  if (!side) {
    const leftPrefix = name.match(/^left[_\-.\s]?(.*)$/i);
    const rightPrefix = name.match(/^right[_\-.\s]?(.*)$/i);
    if (leftPrefix && leftPrefix[1]) {
      side = 'left';
      name = leftPrefix[1];
    } else if (rightPrefix && rightPrefix[1]) {
      side = 'right';
      name = rightPrefix[1];
    } else {
      const shortPrefix = name.match(/^([LR])[_\-.](.+)$/i);
      if (shortPrefix) {
        side = shortPrefix[1]!.toUpperCase() === 'L' ? 'left' : 'right';
        name = shortPrefix[2]!;
      }
    }
  }

  // Normalize separators and camelCase to lowercase alphanumeric + underscore
  const core = name
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .replace(/[\s.\-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .toLowerCase();

  return { side, core };
}

type SidedSlot =
  | 'Shoulder'
  | 'UpperArm'
  | 'LowerArm'
  | 'Hand'
  | 'UpperLeg'
  | 'LowerLeg'
  | 'Foot'
  | 'Toes'
  | 'ThumbMetacarpal'
  | 'ThumbProximal'
  | 'ThumbDistal'
  | 'IndexProximal'
  | 'IndexIntermediate'
  | 'IndexDistal'
  | 'MiddleProximal'
  | 'MiddleIntermediate'
  | 'MiddleDistal'
  | 'RingProximal'
  | 'RingIntermediate'
  | 'RingDistal'
  | 'LittleProximal'
  | 'LittleIntermediate'
  | 'LittleDistal';

function matchCenterSlot(core: string): HumanBone | null {
  if (core === 'hips' || core === 'pelvis' || core === 'hip' || core === 'root_hips') return 'hips';
  if (core === 'spine' || core === 'spine_01' || core === 'spine_1' || core === 'spine1') return 'spine';
  if (core === 'chest' || core === 'spine_02' || core === 'spine_2' || core === 'spine2' || core === 'ribcage') {
    return 'chest';
  }
  if (
    core === 'upper_chest' ||
    core === 'upperchest' ||
    core === 'spine_03' ||
    core === 'spine_3' ||
    core === 'spine3'
  ) {
    return 'upperChest';
  }
  if (core === 'neck' || core === 'neck_01' || core === 'neck_1' || core === 'neck1') return 'neck';
  if (core === 'head') return 'head';
  return null;
}

function matchFingerSlot(core: string): SidedSlot | null {
  // Thumb (1/01 -> Metacarpal, 2/02 -> Proximal, 3/03 -> Distal)
  if (/^hand_?thumb_?1$|^thumb_?(0?1|metacarpal)$/.test(core)) return 'ThumbMetacarpal';
  if (/^hand_?thumb_?2$|^thumb_?(0?2|proximal)$/.test(core)) return 'ThumbProximal';
  if (/^hand_?thumb_?3$|^thumb_?(0?3|distal)$/.test(core)) return 'ThumbDistal';

  // Index
  if (/^(hand_?|f_)?index_?(0?1|proximal)$/.test(core)) return 'IndexProximal';
  if (/^(hand_?|f_)?index_?(0?2|intermediate|middle)$/.test(core)) return 'IndexIntermediate';
  if (/^(hand_?|f_)?index_?(0?3|distal)$/.test(core)) return 'IndexDistal';

  // Middle
  if (/^(hand_?|f_)?middle_?(0?1|proximal)$/.test(core)) return 'MiddleProximal';
  if (/^(hand_?|f_)?middle_?(0?2|intermediate)$/.test(core)) return 'MiddleIntermediate';
  if (/^(hand_?|f_)?middle_?(0?3|distal)$/.test(core)) return 'MiddleDistal';

  // Ring
  if (/^(hand_?|f_)?ring_?(0?1|proximal)$/.test(core)) return 'RingProximal';
  if (/^(hand_?|f_)?ring_?(0?2|intermediate)$/.test(core)) return 'RingIntermediate';
  if (/^(hand_?|f_)?ring_?(0?3|distal)$/.test(core)) return 'RingDistal';

  // Little / Pinky
  if (/^(hand_?|f_)?(pinky|little|small)_?(0?1|proximal)$/.test(core)) return 'LittleProximal';
  if (/^(hand_?|f_)?(pinky|little|small)_?(0?2|intermediate)$/.test(core)) return 'LittleIntermediate';
  if (/^(hand_?|f_)?(pinky|little|small)_?(0?3|distal)$/.test(core)) return 'LittleDistal';

  return null;
}

function matchSidedSlot(core: string): SidedSlot | null {
  if (core === 'shoulder' || core === 'clavicle' || core === 'collar') return 'Shoulder';
  if (core === 'upper_arm' || core === 'upperarm' || core === 'arm' || core === 'shoulder_arm') return 'UpperArm';
  if (core === 'lower_arm' || core === 'lowerarm' || core === 'forearm' || core === 'fore_arm' || core === 'elbow') {
    return 'LowerArm';
  }
  if (core === 'hand' || core === 'wrist') return 'Hand';
  if (core === 'upper_leg' || core === 'upperleg' || core === 'up_leg' || core === 'upleg' || core === 'thigh') {
    return 'UpperLeg';
  }
  if (
    core === 'lower_leg' ||
    core === 'lowerleg' ||
    core === 'leg' ||
    core === 'shin' ||
    core === 'calf' ||
    core === 'knee'
  ) {
    return 'LowerLeg';
  }
  if (core === 'foot' || core === 'ankle') return 'Foot';
  if (core === 'toes' || core === 'toe' || core === 'toe_base' || core === 'toebase' || core === 'ball') {
    return 'Toes';
  }
  return matchFingerSlot(core);
}

/**
 * Maps a 3D model's skeleton to RipplePose's VRM 1.0 `HumanBone` names.
 * Priority: VRM 1.0 extension > VRM 0.x extension > heuristic name matching.
 */
export function mapHumanoidBones(root: THREE.Object3D, vrm?: VrmExtensionData): BoneMapResult {
  if (vrm?.version === '1.0') {
    return mapVrmBones(vrm, 'vrm1');
  }
  if (vrm?.version === '0.x') {
    return mapVrmBones(vrm, 'vrm0');
  }

  const allBones = collectBones(root);
  if (allBones.length === 0) {
    return computeResult(null, {});
  }

  const rigSource = detectHeuristicRigSource(allBones);
  const candidates: Partial<Record<HumanBone, THREE.Bone>> = {};
  const used = new Set<THREE.Bone>();

  for (const bone of allBones) {
    const { side, core } = normalizeBoneName(bone.name);
    let slot: HumanBone | null = null;

    if (!side) {
      slot = matchCenterSlot(core);
    } else {
      const sided = matchSidedSlot(core);
      if (sided) {
        slot = `${side}${sided}` as HumanBone;
      }
    }

    if (slot && !candidates[slot] && !used.has(bone)) {
      candidates[slot] = bone;
      used.add(bone);
    }
  }

  // Validate hierarchy consistency: every non-hips bone must be a descendant of hips
  const hips = candidates.hips;
  if (hips) {
    for (const key of Object.keys(candidates) as HumanBone[]) {
      if (key === 'hips') continue;
      const bone = candidates[key];
      if (bone && !isDescendantOf(bone, hips)) {
        delete candidates[key];
      }
    }
  }

  return computeResult(rigSource, candidates);
}
