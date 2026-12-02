import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { VrmExtensionData } from '../../src/import/types';
import { mapHumanoidBones } from '../../src/rig/boneMapper';

function makeBone(name: string, parent?: THREE.Object3D): THREE.Bone {
  const b = new THREE.Bone();
  b.name = name;
  if (parent) parent.add(b);
  return b;
}

function buildSkeleton(names: {
  hips: string;
  spine: string;
  chest?: string;
  neck?: string;
  head: string;
  lShoulder?: string;
  lUpperArm: string;
  lLowerArm: string;
  lHand: string;
  rShoulder?: string;
  rUpperArm: string;
  rLowerArm: string;
  rHand: string;
  lUpperLeg: string;
  lLowerLeg: string;
  lFoot: string;
  rUpperLeg: string;
  rLowerLeg: string;
  rFoot: string;
  fingers?: string[];
}) {
  const root = new THREE.Group();
  const hips = makeBone(names.hips, root);
  const spine = makeBone(names.spine, hips);
  const chest = names.chest ? makeBone(names.chest, spine) : spine;
  const neck = names.neck ? makeBone(names.neck, chest) : chest;
  makeBone(names.head, neck);

  const lSh = names.lShoulder ? makeBone(names.lShoulder, chest) : chest;
  const lUA = makeBone(names.lUpperArm, lSh);
  const lLA = makeBone(names.lLowerArm, lUA);
  const lHand = makeBone(names.lHand, lLA);

  const rSh = names.rShoulder ? makeBone(names.rShoulder, chest) : chest;
  const rUA = makeBone(names.rUpperArm, rSh);
  const rLA = makeBone(names.rLowerArm, rUA);
  const rHand = makeBone(names.rHand, rLA);

  const lUL = makeBone(names.lUpperLeg, hips);
  const lLL = makeBone(names.lLowerLeg, lUL);
  makeBone(names.lFoot, lLL);

  const rUL = makeBone(names.rUpperLeg, hips);
  const rLL = makeBone(names.rLowerLeg, rUL);
  makeBone(names.rFoot, rLL);

  if (names.fingers) {
    for (const f of names.fingers) {
      const parent = /right|_r|\.r/i.test(f) ? rHand : lHand;
      makeBone(f, parent);
    }
  }

  return root;
}

describe('mapHumanoidBones', () => {
  it('maps VRM 1.0 extension bones directly', () => {
    const root = new THREE.Group();
    const hips = makeBone('J_Bip_C_Hips', root);
    const spine = makeBone('J_Bip_C_Spine', hips);
    const head = makeBone('J_Bip_C_Head', spine);
    const lUA = makeBone('b_l_arm', spine);
    const lLA = makeBone('b_l_forearm', lUA);
    const rUA = makeBone('b_r_arm', spine);
    const rLA = makeBone('b_r_forearm', rUA);
    const lUL = makeBone('b_l_thigh', hips);
    const lLL = makeBone('b_l_shin', lUL);
    const rUL = makeBone('b_r_thigh', hips);
    const rLL = makeBone('b_r_shin', rUL);

    const vrm: VrmExtensionData = {
      version: '1.0',
      humanBones: {
        hips,
        spine,
        head,
        leftUpperArm: lUA,
        leftLowerArm: lLA,
        rightUpperArm: rUA,
        rightLowerArm: rLA,
        leftUpperLeg: lUL,
        leftLowerLeg: lLL,
        rightUpperLeg: rUL,
        rightLowerLeg: rLL,
      },
    };

    const res = mapHumanoidBones(root, vrm);
    expect(res.rigSource).toBe('vrm1');
    expect(res.isHumanoid).toBe(true);
    expect(res.mappedBoneCount).toBe(11);
    expect(res.bones.hips).toBe(hips);
    expect(res.bones.leftUpperArm).toBe(lUA);
  });

  it('maps VRM 0.x extension and remaps thumb bones to VRM 1.0', () => {
    const root = new THREE.Group();
    const hips = makeBone('hips', root);
    const spine = makeBone('spine', hips);
    const lUA = makeBone('lUA', spine);
    const lLA = makeBone('lLA', lUA);
    const rUA = makeBone('rUA', spine);
    const rLA = makeBone('rLA', rUA);
    const lUL = makeBone('lUL', hips);
    const lLL = makeBone('lLL', lUL);
    const rUL = makeBone('rUL', hips);
    const rLL = makeBone('rLL', rUL);

    const lt1 = makeBone('lt1', lLA);
    const lt2 = makeBone('lt2', lt1);
    const lt3 = makeBone('lt3', lt2);
    const rt1 = makeBone('rt1', rLA);
    const rt2 = makeBone('rt2', rt1);
    const rt3 = makeBone('rt3', rt2);

    const vrm = {
      version: '0.x',
      humanBones: {
        hips,
        spine,
        leftUpperArm: lUA,
        leftLowerArm: lLA,
        rightUpperArm: rUA,
        rightLowerArm: rLA,
        leftUpperLeg: lUL,
        leftLowerLeg: lLL,
        rightUpperLeg: rUL,
        rightLowerLeg: rLL,
        leftThumbProximal: lt1,
        leftThumbIntermediate: lt2,
        leftThumbDistal: lt3,
        rightThumbProximal: rt1,
        rightThumbIntermediate: rt2,
        rightThumbDistal: rt3,
      } as unknown as VrmExtensionData['humanBones'],
    } satisfies VrmExtensionData;

    const res = mapHumanoidBones(root, vrm);
    expect(res.rigSource).toBe('vrm0');
    expect(res.isHumanoid).toBe(true);
    expect(res.hasFingers).toBe(true);
    expect(res.bones.leftThumbMetacarpal).toBe(lt1);
    expect(res.bones.leftThumbProximal).toBe(lt2);
    expect(res.bones.leftThumbDistal).toBe(lt3);
    expect(res.bones.rightThumbMetacarpal).toBe(rt1);
    expect(res.bones.rightThumbProximal).toBe(rt2);
    expect(res.bones.rightThumbDistal).toBe(rt3);
  });

  it('maps Mixamo skeletons including fingers', () => {
    const root = buildSkeleton({
      hips: 'mixamorig:Hips',
      spine: 'mixamorig:Spine',
      chest: 'mixamorig:Spine2',
      neck: 'mixamorig:Neck',
      head: 'mixamorig:Head',
      lShoulder: 'mixamorig:LeftShoulder',
      lUpperArm: 'mixamorig:LeftArm',
      lLowerArm: 'mixamorig:LeftForeArm',
      lHand: 'mixamorig:LeftHand',
      rShoulder: 'mixamorig:RightShoulder',
      rUpperArm: 'mixamorig:RightArm',
      rLowerArm: 'mixamorig:RightForeArm',
      rHand: 'mixamorig:RightHand',
      lUpperLeg: 'mixamorig:LeftUpLeg',
      lLowerLeg: 'mixamorig:LeftLeg',
      lFoot: 'mixamorig:LeftFoot',
      rUpperLeg: 'mixamorig:RightUpLeg',
      rLowerLeg: 'mixamorig:RightLeg',
      rFoot: 'mixamorig:RightFoot',
      fingers: [
        'mixamorig:LeftHandThumb1',
        'mixamorig:LeftHandThumb2',
        'mixamorig:LeftHandThumb3',
        'mixamorig:LeftHandIndex1',
        'mixamorig:LeftHandIndex2',
        'mixamorig:LeftHandIndex3',
        'mixamorig:RightHandPinky1',
        'mixamorig:RightHandPinky2',
        'mixamorig:RightHandPinky3',
      ],
    });

    const res = mapHumanoidBones(root);
    expect(res.rigSource).toBe('mixamo');
    expect(res.isHumanoid).toBe(true);
    expect(res.hasFingers).toBe(true);
    expect(res.bones.hips?.name).toBe('mixamorig:Hips');
    expect(res.bones.leftThumbMetacarpal?.name).toBe('mixamorig:LeftHandThumb1');
    expect(res.bones.rightLittleDistal?.name).toBe('mixamorig:RightHandPinky3');
  });

  it('maps Rigify skeletons', () => {
    const root = buildSkeleton({
      hips: 'DEF-pelvis',
      spine: 'DEF-spine',
      chest: 'DEF-chest',
      neck: 'DEF-neck',
      head: 'DEF-head',
      lShoulder: 'DEF-shoulder.L',
      lUpperArm: 'DEF-upper_arm.L',
      lLowerArm: 'DEF-forearm.L',
      lHand: 'DEF-hand.L',
      rShoulder: 'DEF-shoulder.R',
      rUpperArm: 'DEF-upper_arm.R',
      rLowerArm: 'DEF-forearm.R',
      rHand: 'DEF-hand.R',
      lUpperLeg: 'DEF-thigh.L',
      lLowerLeg: 'DEF-shin.L',
      lFoot: 'DEF-foot.L',
      rUpperLeg: 'DEF-thigh.R',
      rLowerLeg: 'DEF-shin.R',
      rFoot: 'DEF-foot.R',
    });

    const res = mapHumanoidBones(root);
    expect(res.rigSource).toBe('rigify');
    expect(res.isHumanoid).toBe(true);
    expect(res.bones.leftUpperArm?.name).toBe('DEF-upper_arm.L');
    expect(res.bones.rightLowerLeg?.name).toBe('DEF-shin.R');
  });

  it('maps UE/generic skeletons', () => {
    const root = buildSkeleton({
      hips: 'pelvis',
      spine: 'spine_01',
      chest: 'spine_02',
      neck: 'neck_01',
      head: 'head',
      lShoulder: 'clavicle_l',
      lUpperArm: 'upperarm_l',
      lLowerArm: 'lowerarm_l',
      lHand: 'hand_l',
      rShoulder: 'clavicle_r',
      rUpperArm: 'upperarm_r',
      rLowerArm: 'lowerarm_r',
      rHand: 'hand_r',
      lUpperLeg: 'thigh_l',
      lLowerLeg: 'calf_l',
      lFoot: 'foot_l',
      rUpperLeg: 'thigh_r',
      rLowerLeg: 'calf_r',
      rFoot: 'foot_r',
    });

    const res = mapHumanoidBones(root);
    expect(res.rigSource).toBe('generic');
    expect(res.isHumanoid).toBe(true);
    expect(res.bones.hips?.name).toBe('pelvis');
    expect(res.bones.leftLowerLeg?.name).toBe('calf_l');
  });

  it('rejects candidate bones that are not descendants of hips', () => {
    const root = buildSkeleton({
      hips: 'Hips',
      spine: 'Spine',
      head: 'Head',
      lUpperArm: 'LeftArm',
      lLowerArm: 'LeftForeArm',
      lHand: 'LeftHand',
      rUpperArm: 'RightArm',
      rLowerArm: 'RightForeArm',
      rHand: 'RightHand',
      lUpperLeg: 'LeftUpLeg',
      lLowerLeg: 'LeftLeg',
      lFoot: 'LeftFoot',
      rUpperLeg: 'RightUpLeg',
      rLowerLeg: 'RightLeg',
      rFoot: 'RightFoot',
    });

    // Add a bogus LeftArm outside Hips hierarchy before Hips? No, test a detached bone
    const detachedRoot = new THREE.Group();
    makeBone('Hips', detachedRoot);
    makeBone('Spine', detachedRoot); // sibling of Hips, not descendant!
    expect(mapHumanoidBones(detachedRoot).isHumanoid).toBe(false);
    expect(mapHumanoidBones(root).isHumanoid).toBe(true);
  });

  it('returns isHumanoid: false for non-humanoid or static rigs', () => {
    const propRoot = new THREE.Group();
    const base = makeBone('root_ctrl', propRoot);
    makeBone('lid_hinge', base);
    makeBone('handle_01', base);

    const res = mapHumanoidBones(propRoot);
    expect(res.isHumanoid).toBe(false);
  });
});
