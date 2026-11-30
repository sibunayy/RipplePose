import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { applyBody, type RigManifest } from '../../src/character/applyBody';
import { createMannequinInstance, prepareMannequinSource } from '../../src/character/mannequinAsset';
import { DEFAULT_BODY, RELAXED_POSE } from '../../src/doc/defaults';
import type { HumanBone } from '../../src/rig/humanBones';

const modelsDir = fileURLToPath(new URL('../../public/models/', import.meta.url));
const manifest = JSON.parse(readFileSync(modelsDir + 'mannequin.rig.json', 'utf8')) as RigManifest;

async function loadScene(): Promise<THREE.Group> {
  const buf = readFileSync(modelsDir + 'mannequin.glb');
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  return gltf.scene;
}

function skinnedMeshOf(root: THREE.Object3D): THREE.SkinnedMesh {
  let mesh: THREE.SkinnedMesh | undefined;
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh;
  });
  return mesh!;
}

function skinnedPositions(mesh: THREE.SkinnedMesh, indices: number[]): THREE.Vector3[] {
  mesh.updateWorldMatrix(true, false);
  mesh.skeleton.update();
  return indices.map((i) => mesh.getVertexPosition(i, new THREE.Vector3()));
}

const SAMPLE = Array.from({ length: 64 }, (_, i) => (i * 2017) % 12928);

let source: THREE.Group;
let rawSkinned: THREE.Vector3[];

beforeAll(async () => {
  source = await loadScene();
  rawSkinned = skinnedPositions(skinnedMeshOf(source), SAMPLE);
  prepareMannequinSource(source);
});

describe('mannequin asset', () => {
  it('dequantising the source keeps skinned rest positions and is idempotent', () => {
    const mesh = skinnedMeshOf(source);
    expect(mesh.geometry.getAttribute('position').array).toBeInstanceOf(Float32Array);
    prepareMannequinSource(source);
    const after = skinnedPositions(mesh, SAMPLE);
    after.forEach((p, i) => expect(p.distanceTo(rawSkinned[i]!)).toBeLessThan(1e-5));
    // Bind-space geometry is now in metres: inverse bind = inverse(bone world).
    const sk = mesh.skeleton;
    const d = sk.bones[3]!.matrixWorld.clone().multiply(sk.boneInverses[3]!);
    const identity = new THREE.Matrix4().elements;
    d.elements.forEach((v, i) => expect(v).toBeCloseTo(identity[i]!, 5));
  });

  it('instances do not share a skeleton or inverse bind matrices', () => {
    const a = createMannequinInstance(source, manifest);
    const b = createMannequinInstance(source, manifest);
    expect(a.skeleton).not.toBe(b.skeleton);
    expect(a.skeleton.boneInverses).not.toBe(b.skeleton.boneInverses);
    expect(a.boneByHuman.get('leftHand')).not.toBe(b.boneByHuman.get('leftHand'));
    expect(a.boneByHuman.size).toBe(Object.keys(manifest.bones).length);
    applyBody(a.skeleton, a.bind, manifest, { ...DEFAULT_BODY, age: 0 }, {});
    const before = b.skeleton.boneInverses[5]!.clone();
    applyBody(a.skeleton, a.bind, manifest, { ...DEFAULT_BODY, age: 1 }, {});
    expect(b.skeleton.boneInverses[5]!.equals(before)).toBe(true);
    expect(a.mesh.frustumCulled).toBe(false);
    expect(a.mesh.castShadow && a.mesh.receiveShadow).toBe(true);
  });

  it('child body: joints follow jointOffsets and bind-pose skin equals the morphed mesh', () => {
    const inst = createMannequinInstance(source, manifest);
    const restElbow = inst.boneByHuman.get('leftLowerArm')!.getWorldPosition(new THREE.Vector3());
    applyBody(inst.skeleton, inst.bind, manifest, { ...DEFAULT_BODY, age: 0 }, {});
    const off = manifest.jointOffsets.child!.leftLowerArm!;
    const elbow = inst.boneByHuman.get('leftLowerArm')!.getWorldPosition(new THREE.Vector3());
    expect(elbow.distanceTo(restElbow.clone().add(new THREE.Vector3(...off)))).toBeLessThan(1e-4);

    const geo = inst.mesh.geometry;
    const pos = geo.getAttribute('position');
    const childIdx = inst.mesh.morphTargetDictionary!.child!;
    const delta = geo.morphAttributes.position![childIdx]!;
    const skinned = skinnedPositions(inst.mesh, SAMPLE);
    SAMPLE.forEach((v, i) => {
      const expected = new THREE.Vector3().fromBufferAttribute(pos, v).add(new THREE.Vector3().fromBufferAttribute(delta, v));
      expect(skinned[i]!.distanceTo(expected)).toBeLessThan(1e-4);
    });
  });

  it('relaxed pose puts both hands below shoulders and at the sides', () => {
    const inst = createMannequinInstance(source, manifest);
    applyBody(inst.skeleton, inst.bind, manifest, DEFAULT_BODY, RELAXED_POSE);
    inst.root.updateMatrixWorld(true);
    const wp = (b: HumanBone) => inst.boneByHuman.get(b)!.getWorldPosition(new THREE.Vector3());
    for (const side of ['left', 'right'] as const) {
      const hand = wp(`${side}Hand`);
      const shoulder = wp(`${side}UpperArm`);
      expect(hand.y).toBeLessThan(shoulder.y - 0.25);
      expect(Math.abs(hand.x)).toBeLessThan(Math.abs(shoulder.x) + 0.25);
    }
    // Relaxed, not just "below": hands hang near the hips rather than out in an A-pose.
    expect(wp('leftHand').y).toBeLessThan(0.9);
    expect(wp('leftHand').x).toBeGreaterThan(0.1);
    expect(wp('rightHand').x).toBeLessThan(-0.1);
  });
});
