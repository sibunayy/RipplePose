import * as THREE from 'three';

/**
 * Curated artist-studio matte-clay palette matching the mannequin (`#b9b4ad`, roughness 0.85,
 * metalness 0). Props share cached material instances so adding objects adds zero shader bloat.
 */
export const PROP_VARIANT_COLORS = [
  '#b9b4ad', // clayMain (matches mannequin)
  '#c4b8a6', // clayWarm
  '#9ea4ad', // clayCool
  '#6c7078', // clayDark
  '#8f8a82', // clayAccent
] as const;

const materialPool = new Map<number, THREE.MeshStandardMaterial>();

function normalizeVariant(variant = 0): number {
  const n = PROP_VARIANT_COLORS.length;
  if (!Number.isFinite(variant)) return 0;
  const idx = Math.floor(variant) % n;
  return idx < 0 ? idx + n : idx;
}

/**
 * Returns a shared, cached matte-clay `MeshStandardMaterial` for `variant`.
 * Never dispose this material per prop instance — it is owned by the studio material pool.
 */
export function getSharedClayMaterial(variant = 0): THREE.MeshStandardMaterial {
  const idx = normalizeVariant(variant);
  let mat = materialPool.get(idx);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      color: PROP_VARIANT_COLORS[idx],
      roughness: 0.85,
      metalness: 0.0,
    });
    mat.userData.sharedClay = true;
    materialPool.set(idx, mat);
  }
  return mat;
}
