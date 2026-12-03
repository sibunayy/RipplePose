/*
 * The three.js skeleton of the MakeHuman figure, built from the engine's fitted bones.
 *
 * Bone frames follow Blender's glTF exporter with export_yup (what the old mannequin.glb had, so
 * every saved pose, hand shape and joint limit keeps its meaning): the exporter converts positions
 * to Y up but keeps each bone's own axes, i.e. world rest = C · M_blender where C turns Blender's
 * frame into ours. joints.ts returns M in our frame (C · M_blender · Cᵀ), so the glTF frame is
 * M_ours · C. Checked against mannequin.glb: identical heads (0.001 mm) and frames.
 *
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE).
 */
import * as THREE from 'three';

/** Blender -> ours rotation (x, y, z) -> (x, z, −y), as a 4x4. */
const C = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1);

/** World rest frame (glTF convention) of bone `i` from the engine's row-major matrices. */
export function restWorldMatrix(matrices: ArrayLike<number>, i: number, out = new THREE.Matrix4()): THREE.Matrix4 {
  const m = matrices;
  const o = i * 16;
  out.set(
    m[o]!, m[o + 1]!, m[o + 2]!, m[o + 3]!,
    m[o + 4]!, m[o + 5]!, m[o + 6]!, m[o + 7]!,
    m[o + 8]!, m[o + 9]!, m[o + 10]!, m[o + 11]!,
    m[o + 12]!, m[o + 13]!, m[o + 14]!, m[o + 15]!,
  );
  return out.multiply(C);
}

/**
 * Bones named and parented like the rig, posed at the given rest frames. Returns them in
 * `boneOrder` order, plus the root bones (no parent).
 */
export function buildBones(
  boneOrder: readonly string[],
  parents: readonly string[],
  matrices: ArrayLike<number>,
): { bones: THREE.Bone[]; roots: THREE.Bone[] } {
  const index = new Map(boneOrder.map((b, i) => [b, i]));
  const world = boneOrder.map((_, i) => restWorldMatrix(matrices, i));
  const bones = boneOrder.map((name) => {
    const b = new THREE.Bone();
    b.name = name;
    return b;
  });
  const roots: THREE.Bone[] = [];
  const local = new THREE.Matrix4();
  bones.forEach((bone, i) => {
    const p = parents[i] ? index.get(parents[i]!) : undefined;
    if (p === undefined) {
      if (parents[i]) throw new Error(`bone ${boneOrder[i]} has unknown parent ${parents[i]}`);
      local.copy(world[i]!);
      roots.push(bone);
    } else {
      local.copy(world[p]!).invert().multiply(world[i]!);
      bones[p]!.add(bone);
    }
    local.decompose(bone.position, bone.quaternion, bone.scale);
    bone.scale.set(1, 1, 1);
  });
  return { bones, roots };
}
