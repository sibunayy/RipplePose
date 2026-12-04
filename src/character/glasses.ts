/*
 * RipplePose's own stylized eyeglasses (not MakeHuman data): a small procedural mesh skinned to the
 * head bone and scaled to the current head. The only part of the pre-MakeHuman wardrobe still used
 * (src/character/mhWardrobe.ts wears it next to MakeHuman's garments).
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE).
 */
import * as THREE from 'three';
import { DEFAULT_WEARABLES } from '../doc/defaults';

function createGlassesMaterial(color: string): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.15, side: THREE.DoubleSide });
}

/* ---------- Stylized Glasses Wearable (Head-Bone Skinned + Head-Delta Fitted) ---------- */

const GLASSES_REST_BRIDGE_Y = 1.556;
const GLASSES_REST_BRIDGE_Z = 0.1515;

interface GlassesPartSpec {
  geometry: THREE.BufferGeometry;
  position: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
}

function mergeStaticGeometries(parts: readonly GlassesPartSpec[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;

  const prepared = parts.map((p) => {
    const g = p.geometry;
    const mat = new THREE.Matrix4().compose(
      new THREE.Vector3(...p.position),
      new THREE.Quaternion().setFromEuler(
        new THREE.Euler(...(p.rotation ?? [0, 0, 0]), 'XYZ'),
      ),
      new THREE.Vector3(...(p.scale ?? [1, 1, 1])),
    );
    g.applyMatrix4(mat);
    const pos = g.getAttribute('position');
    const idx = g.getIndex();
    totalVerts += pos.count;
    totalIndices += idx ? idx.count : pos.count;
    return g;
  });

  const positions = new Float32Array(totalVerts * 3);
  const indices = new Uint16Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of prepared) {
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      positions[(vOffset + i) * 3] = pos.getX(i);
      positions[(vOffset + i) * 3 + 1] = pos.getY(i);
      positions[(vOffset + i) * 3 + 2] = pos.getZ(i);
    }
    const idx = g.getIndex();
    if (idx) {
      for (let i = 0; i < idx.count; i++) {
        indices[iOffset + i] = idx.getX(i) + vOffset;
      }
      iOffset += idx.count;
    } else {
      for (let i = 0; i < pos.count; i++) {
        indices[iOffset + i] = vOffset + i;
      }
      iOffset += pos.count;
    }
    vOffset += pos.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.computeVertexNormals();
  return merged;
}

let cachedGlassesBase: {
  positions: Float32Array;
  indices: Uint16Array;
} | null = null;

function getGlassesBaseGeometryData(): { positions: Float32Array; indices: Uint16Array } {
  if (cachedGlassesBase) return cachedGlassesBase;

  const y = GLASSES_REST_BRIDGE_Y;
  const z = GLASSES_REST_BRIDGE_Z;

  const merged = mergeStaticGeometries([
    // Left & right slightly elliptical frames
    {
      geometry: new THREE.TorusGeometry(0.021, 0.0028, 8, 20),
      position: [-0.032, y, z],
      scale: [1.14, 0.92, 1],
    },
    {
      geometry: new THREE.TorusGeometry(0.021, 0.0028, 8, 20),
      position: [0.032, y, z],
      scale: [1.14, 0.92, 1],
    },
    // Nose bridge
    {
      geometry: new THREE.BoxGeometry(0.02, 0.0038, 0.0038),
      position: [0, y + 0.004, z],
    },
    // Outer browline hinges / endpieces connecting rims to temple arms
    {
      geometry: new THREE.BoxGeometry(0.02, 0.004, 0.0042),
      position: [-0.062, y + 0.004, z - 0.003],
      rotation: [0, -0.25, 0],
    },
    {
      geometry: new THREE.BoxGeometry(0.02, 0.004, 0.0042),
      position: [0.062, y + 0.004, z - 0.003],
      rotation: [0, 0.25, 0],
    },
    // Left & right temple arms resting outside the temples
    {
      geometry: new THREE.BoxGeometry(0.0034, 0.0042, 0.118),
      position: [-0.072, y + 0.003, z - 0.061],
    },
    {
      geometry: new THREE.BoxGeometry(0.0034, 0.0042, 0.118),
      position: [0.072, y + 0.003, z - 0.061],
    },
    // Gentle downward ear-hooks behind the ears
    {
      geometry: new THREE.BoxGeometry(0.0034, 0.024, 0.0044),
      position: [-0.072, y - 0.008, z - 0.12],
      rotation: [0.24, 0, 0],
    },
    {
      geometry: new THREE.BoxGeometry(0.0034, 0.024, 0.0044),
      position: [0.072, y - 0.008, z - 0.12],
      rotation: [0.24, 0, 0],
    },
  ]);

  const posAttr = merged.getAttribute('position');
  const idxAttr = merged.getIndex()!;
  cachedGlassesBase = {
    positions: new Float32Array(posAttr.array as Float32Array),
    indices: new Uint16Array(idxAttr.array as Uint16Array),
  };
  merged.dispose();
  return cachedGlassesBase;
}

function findHeadBoneIndex(mannequinMesh: THREE.SkinnedMesh): number {
  const bones = mannequinMesh.skeleton.bones;
  for (let i = 0; i < bones.length; i++) {
    const n = bones[i]!.name.toLowerCase();
    if (n === 'head') return i;
  }
  for (let i = 0; i < bones.length; i++) {
    const n = bones[i]!.name.toLowerCase();
    if (n.includes('head')) return i;
  }
  return 0;
}

interface HeadFitMetrics {
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
}

function measureHeadFitMetrics(
  mannequinBasePositions: Float32Array,
  mannequinDeformedPositions: Float32Array,
): HeadFitMetrics | null {
  const count = Math.min(
    Math.floor(mannequinBasePositions.length / 3),
    Math.floor(mannequinDeformedPositions.length / 3),
  );

  let rMinX = Infinity, rMaxX = -Infinity;
  let rMinY = Infinity, rMaxY = -Infinity;
  let rMinZ = Infinity, rMaxZ = -Infinity;
  let dMinX = Infinity, dMaxX = -Infinity;
  let dMinY = Infinity, dMaxY = -Infinity;
  let dMinZ = Infinity, dMaxZ = -Infinity;
  let headCount = 0;

  let eyeCount = 0;
  let dEyeSumY = 0;
  let dEyeMaxZ = -Infinity;
  let rEyeMaxZ = -Infinity;

  for (let v = 0, o = 0; v < count; v++, o += 3) {
    const rx = mannequinBasePositions[o]!;
    const ry = mannequinBasePositions[o + 1]!;
    const rz = mannequinBasePositions[o + 2]!;
    if (ry < 1.445) continue;

    const dx = mannequinDeformedPositions[o]!;
    const dy = mannequinDeformedPositions[o + 1]!;
    const dz = mannequinDeformedPositions[o + 2]!;

    if (rx < rMinX) rMinX = rx;
    if (rx > rMaxX) rMaxX = rx;
    if (ry < rMinY) rMinY = ry;
    if (ry > rMaxY) rMaxY = ry;
    if (rz < rMinZ) rMinZ = rz;
    if (rz > rMaxZ) rMaxZ = rz;

    if (dx < dMinX) dMinX = dx;
    if (dx > dMaxX) dMaxX = dx;
    if (dy < dMinY) dMinY = dy;
    if (dy > dMaxY) dMaxY = dy;
    if (dz < dMinZ) dMinZ = dz;
    if (dz > dMaxZ) dMaxZ = dz;
    headCount++;

    if (ry >= 1.54 && ry <= 1.58 && Math.abs(rx) <= 0.025 && rz > 0.1) {
      dEyeSumY += dy;
      if (dz > dEyeMaxZ) dEyeMaxZ = dz;
      if (rz > rEyeMaxZ) rEyeMaxZ = rz;
      eyeCount++;
    }
  }

  if (headCount < 16) return null;

  const rW = Math.max(0.05, rMaxX - rMinX);
  const rH = Math.max(0.05, rMaxY - rMinY);
  const rD = Math.max(0.05, rMaxZ - rMinZ);
  const dW = Math.max(0.05, dMaxX - dMinX);
  const dH = Math.max(0.05, dMaxY - dMinY);
  const dD = Math.max(0.05, dMaxZ - dMinZ);

  const clampScale = (s: number) => Math.max(0.65, Math.min(2.0, s));
  const scaleX = clampScale(dW / rW);
  const scaleY = clampScale(dH / rH);
  const scaleZ = clampScale(dD / rD);
  const uniformFrame = clampScale((scaleX + scaleY) * 0.5);

  const anchorX = (dMinX + dMaxX) * 0.5;
  const anchorY = eyeCount > 0 ? dEyeSumY / eyeCount : dMinY + 0.52 * dH;
  const clearance = Math.max(0.0055, GLASSES_REST_BRIDGE_Z - (Number.isFinite(rEyeMaxZ) ? rEyeMaxZ : 0.1457));
  const anchorZ = Number.isFinite(dEyeMaxZ) ? dEyeMaxZ + clearance * uniformFrame : dMaxZ + 0.005;

  return {
    anchorX,
    anchorY,
    anchorZ,
    scaleX: Math.max(scaleX, uniformFrame),
    scaleY: uniformFrame,
    scaleZ,
  };
}

function fitGlassesGeometry(
  geo: THREE.BufferGeometry,
  basePositions: Float32Array,
  mannequinBasePositions?: Float32Array,
  mannequinDeformedPositions?: Float32Array,
): void {
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!posAttr) return;
  const out = posAttr.array as Float32Array;
  const vCount = Math.min(posAttr.count, Math.floor(basePositions.length / 3));

  const metrics =
    mannequinBasePositions && mannequinDeformedPositions
      ? measureHeadFitMetrics(mannequinBasePositions, mannequinDeformedPositions)
      : null;

  if (!metrics) {
    out.set(basePositions.subarray(0, vCount * 3));
  } else {
    for (let i = 0, o = 0; i < vCount; i++, o += 3) {
      const bx = basePositions[o]!;
      const by = basePositions[o + 1]! - GLASSES_REST_BRIDGE_Y;
      const bz = basePositions[o + 2]! - GLASSES_REST_BRIDGE_Z;
      out[o] = metrics.anchorX + bx * metrics.scaleX;
      out[o + 1] = metrics.anchorY + by * metrics.scaleY;
      out[o + 2] = metrics.anchorZ + bz * metrics.scaleZ;
    }
  }

  posAttr.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
}

/**
 * Builds a clean, lightweight stylized eyeglasses `SkinnedMesh` bound to the mannequin's `head` bone
 * and fitted dynamically to the mannequin's head morphs / Chibi proportions.
 */
export function buildGlassesWearable(
  mannequinMesh: THREE.SkinnedMesh,
  glassesColor = DEFAULT_WEARABLES.glassesColor ?? '#1f2228',
  objectId?: string,
  mannequinBasePositions?: Float32Array,
  mannequinDeformedPositions?: Float32Array,
): THREE.SkinnedMesh {
  const base = getGlassesBaseGeometryData();
  const vCount = Math.floor(base.positions.length / 3);
  const headIdx = findHeadBoneIndex(mannequinMesh);

  const skinIndices = new Uint16Array(vCount * 4);
  const skinWeights = new Float32Array(vCount * 4);
  for (let i = 0; i < vCount; i++) {
    skinIndices[i * 4] = headIdx;
    skinWeights[i * 4] = 1;
  }

  const geo = new THREE.BufferGeometry();
  geo.setIndex(new THREE.BufferAttribute(base.indices.slice(), 1));
  geo.setAttribute('position', new THREE.BufferAttribute(base.positions.slice(), 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  fitGlassesGeometry(geo, base.positions, mannequinBasePositions, mannequinDeformedPositions);

  const mat = createGlassesMaterial(glassesColor);
  const skinned = new THREE.SkinnedMesh(geo, mat);
  skinned.name = 'wardrobe_glasses';
  skinned.castShadow = true;
  skinned.receiveShadow = true;
  skinned.frustumCulled = false;
  skinned.userData.lookRole = 'subject';
  skinned.userData.wardrobeSlot = 'glasses';
  skinned.userData.clothingPart = 'glasses';
  if (objectId) skinned.userData.sceneObjectId = objectId;
  skinned.bind(mannequinMesh.skeleton, mannequinMesh.bindMatrix);
  return skinned;
}

/** Refits procedural glasses to the body's current head (base vs baked body positions). */
export function refitGlassesWearable(glasses: THREE.SkinnedMesh, body: THREE.SkinnedMesh, bodyBasePositions?: Float32Array): void {
  const deformed = body.geometry.getAttribute('position')?.array as Float32Array | undefined;
  fitGlassesGeometry(glasses.geometry, getGlassesBaseGeometryData().positions, bodyBasePositions ?? deformed, deformed);
}
