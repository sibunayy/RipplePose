import * as THREE from 'three';

const DEQUANTIZED = 'ripplePoseDequantized';


function toFloat(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.Float32BufferAttribute {
  const out = new THREE.Float32BufferAttribute(new Float32Array(attr.count * attr.itemSize), attr.itemSize);
  for (let i = 0; i < attr.count; i++) {
    for (let c = 0; c < attr.itemSize; c++) out.setComponent(i, c, attr.getComponent(i, c));
  }
  out.name = attr.name;
  return out;
}

/**
 * The GLB is `KHR_mesh_quantization`-compressed: positions are normalised int16 and the
 * dequantisation transform lives in the inverse bind matrices. Re-binding with
 * `Skeleton.calculateInverses()` would drop that transform, so bake it into float geometry
 * once and make every inverse bind matrix a plain `inverse(boneWorld)`.
 */
function dequantizeSkinnedMesh(mesh: THREE.SkinnedMesh): void {
  const geo = mesh.geometry;
  if (geo.userData[DEQUANTIZED]) return;
  const sk = mesh.skeleton;
  // Rest-pose skin transform in mesh space; identical for every bone when only quantisation is folded in.
  const skinXf = (i: number) =>
    mesh.bindMatrixInverse.clone().multiply(sk.bones[i]!.matrixWorld).multiply(sk.boneInverses[i]!).multiply(mesh.bindMatrix);
  const s = skinXf(0);
  for (let i = 1; i < sk.bones.length; i++) {
    const e = skinXf(i).elements;
    if (e.some((v, k) => Math.abs(v - s.elements[k]!) > 1e-4)) {
      console.warn('skinned GLB: inverse bind matrices are not a shared dequantisation; leaving geometry as-is');
      geo.userData[DEQUANTIZED] = true;
      return;
    }
  }
  const linear = new THREE.Matrix3().setFromMatrix4(s);
  const normalM = new THREE.Matrix3().getNormalMatrix(s);
  const k = Math.cbrt(Math.abs(normalM.determinant())) || 1;
  normalM.multiplyScalar(1 / k);

  const pos = toFloat(geo.getAttribute('position'));
  pos.applyMatrix4(s);
  geo.setAttribute('position', pos);
  const nrm = geo.getAttribute('normal');
  if (nrm) {
    const n = toFloat(nrm);
    n.applyMatrix3(normalM);
    geo.setAttribute('normal', n);
  }
  const mp = geo.morphAttributes.position;
  if (mp) geo.morphAttributes.position = mp.map((a) => toFloat(a).applyMatrix3(linear));
  const mn = geo.morphAttributes.normal;
  if (mn) geo.morphAttributes.normal = mn.map((a) => toFloat(a).applyMatrix3(normalM));
  geo.boundingBox = null;
  geo.boundingSphere = null;
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  // IBM' = IBM · bindMatrix · S⁻¹ · bindMatrixInverse keeps every skinned vertex where it was.
  const post = mesh.bindMatrix.clone().multiply(s.clone().invert()).multiply(mesh.bindMatrixInverse);
  sk.boneInverses = sk.boneInverses.map((m) => m.clone().multiply(post));
  geo.userData[DEQUANTIZED] = true;
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
}

/** Idempotent one-time preparation of a cached skinned GLB scene (wardrobe assets), before any instance is cloned. */
export function prepareSkinnedSource(scene: THREE.Object3D): void {
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) dequantizeSkinnedMesh(o as THREE.SkinnedMesh);
  });
}
