import * as THREE from 'three';

export type WeightBrushMode = 'add' | 'subtract' | 'smooth';

export interface BrushDabParams {
  hitLocal: THREE.Vector3;
  radius: number;
  strength: number;
  pressure: number;
  pointerType: string;
  mode: WeightBrushMode;
  boneIndex: number;
  mirrorBoneIndex?: number | null;
  fallbackParentBoneIndex: number;
  mirrorFallbackParentBoneIndex?: number;
  mirrorX: boolean;
}

export interface SurfaceWeldGraph {
  weldedCount: number;
  renderToWelded: Int32Array;
  weldedToRender: Int32Array[];
  weldedPositions: Float32Array;
  neighbors: Int32Array[];
}

export interface WeldedSkinData {
  weldedCount: number;
  weldedPositions: Float32Array;
  neighbors: Int32Array[];
  weldedIndices: Uint16Array;
  weldedWeights: Float32Array;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

/**
 * Computes effective dab strength from slider strength and pointer pressure.
 * Apple Pencil (`pointerType === 'pen'`) uses a smooth artist pressure curve;
 * mouse and finger fall back to a steady 0.65 multiplier.
 */
export function computeEffectiveStrength(
  strength: number,
  pressure: number,
  pointerType: string,
): number {
  const s = clamp(strength, 0, 1);
  if (pointerType === 'pen') {
    const p = Number.isFinite(pressure) ? clamp(pressure, 0.05, 1) : 0.05;
    return s * Math.pow(p, 1.35);
  }
  return s * 0.65;
}

const HEATMAP_STOPS: ReadonlyArray<readonly [number, number, number]> = [
  [0.11, 0.17, 0.30], // 0.00: deep slate-blue
  [0.08, 0.68, 0.85], // 0.25: cyan
  [0.18, 0.82, 0.38], // 0.50: green
  [0.98, 0.82, 0.15], // 0.75: yellow
  [0.98, 0.22, 0.18], // 1.00: crimson red
];

/**
 * Maps a bone weight in [0, 1] to an sRGB [r, g, b] heatmap color in [0, 1].
 */
export function weightToHeatmapRgb(weight: number): [number, number, number] {
  const w = clamp(weight, 0, 1);
  if (w <= 0) {
    const s = HEATMAP_STOPS[0]!;
    return [s[0], s[1], s[2]];
  }
  if (w >= 1) {
    const s = HEATMAP_STOPS[4]!;
    return [s[0], s[1], s[2]];
  }
  const scaled = w * 4;
  const seg = Math.min(3, Math.floor(scaled));
  const t = scaled - seg;
  const a = HEATMAP_STOPS[seg]!;
  const b = HEATMAP_STOPS[seg + 1]!;
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

/**
 * Builds an O(V + T) spatial-hash weld graph and 1-ring adjacency for any BufferGeometry
 * so weight painting works seamlessly across UV/normal seams on both auto-rigged and imported meshes.
 */
export function buildSurfaceWeldGraph(
  geometry: THREE.BufferGeometry,
  cellMeters = 1e-4,
): SurfaceWeldGraph {
  const posAttr = geometry.getAttribute('position');
  if (!posAttr || posAttr.count === 0) {
    return {
      weldedCount: 0,
      renderToWelded: new Int32Array(0),
      weldedToRender: [],
      weldedPositions: new Float32Array(0),
      neighbors: [],
    };
  }

  const cell = Number.isFinite(cellMeters) && cellMeters > 0 ? cellMeters : 1e-4;
  const invCell = 1 / cell;
  const vCount = posAttr.count;
  const renderToWelded = new Int32Array(vCount);
  const cellMap = new Map<string, number>();
  const weldedCounts: number[] = [];
  const tempPositions: number[] = [];

  for (let v = 0; v < vCount; v += 1) {
    const x = posAttr.getX(v);
    const y = posAttr.getY(v);
    const z = posAttr.getZ(v);
    const ix = Math.round(x * invCell);
    const iy = Math.round(y * invCell);
    const iz = Math.round(z * invCell);
    const key = `${ix},${iy},${iz}`;
    let wIdx = cellMap.get(key);
    if (wIdx === undefined) {
      wIdx = weldedCounts.length;
      cellMap.set(key, wIdx);
      weldedCounts.push(0);
      tempPositions.push(x, y, z);
    }
    renderToWelded[v] = wIdx;
    weldedCounts[wIdx]! += 1;
  }

  const weldedCount = weldedCounts.length;
  const weldedPositions = new Float32Array(tempPositions);
  const weldedToRender: Int32Array[] = new Array(weldedCount);
  const fillCursor = new Int32Array(weldedCount);
  for (let w = 0; w < weldedCount; w += 1) {
    weldedToRender[w] = new Int32Array(weldedCounts[w]!);
  }
  for (let v = 0; v < vCount; v += 1) {
    const w = renderToWelded[v]!;
    const pos = fillCursor[w]!;
    weldedToRender[w]![pos] = v;
    fillCursor[w] = pos + 1;
  }

  const neighborSets: Set<number>[] = Array.from({ length: weldedCount }, () => new Set<number>());
  const indexAttr = geometry.getIndex();
  const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(vCount / 3);

  const link = (a: number, b: number) => {
    if (a === b) return;
    neighborSets[a]!.add(b);
    neighborSets[b]!.add(a);
  };

  for (let t = 0; t < triCount; t += 1) {
    const base = t * 3;
    const i0 = indexAttr ? indexAttr.getX(base) : base;
    const i1 = indexAttr ? indexAttr.getX(base + 1) : base + 1;
    const i2 = indexAttr ? indexAttr.getX(base + 2) : base + 2;
    if (i0 >= vCount || i1 >= vCount || i2 >= vCount) continue;
    const w0 = renderToWelded[i0]!;
    const w1 = renderToWelded[i1]!;
    const w2 = renderToWelded[i2]!;
    link(w0, w1);
    link(w1, w2);
    link(w2, w0);
  }

  const neighbors: Int32Array[] = neighborSets.map((set) => Int32Array.from(set));

  return {
    weldedCount,
    renderToWelded,
    weldedToRender,
    weldedPositions,
    neighbors,
  };
}

const _s0 = new THREE.Vector3();
const _s1 = new THREE.Vector3();
const _s2 = new THREE.Vector3();
const _b0 = new THREE.Vector3();
const _b1 = new THREE.Vector3();
const _b2 = new THREE.Vector3();
const _bary = new THREE.Vector3();

/**
 * Computes the bind-pose local position corresponding to a hit on a deformed (skinned) triangle
 * using barycentric coordinates, so painting stays accurate while Test Bend is active.
 */
export function barycentricBindPosition(
  geometry: THREE.BufferGeometry,
  faceIndex: number,
  hitPointLocal: THREE.Vector3,
  skinnedVertexFn: (vertexIdx: number, out: THREE.Vector3) => void,
): THREE.Vector3 {
  const posAttr = geometry.getAttribute('position');
  if (!posAttr || faceIndex < 0) {
    return hitPointLocal.clone();
  }

  const indexAttr = geometry.getIndex();
  const base = faceIndex * 3;
  const maxIndex = indexAttr ? indexAttr.count : posAttr.count;
  if (base + 2 >= maxIndex) {
    return hitPointLocal.clone();
  }

  const i0 = indexAttr ? indexAttr.getX(base) : base;
  const i1 = indexAttr ? indexAttr.getX(base + 1) : base + 1;
  const i2 = indexAttr ? indexAttr.getX(base + 2) : base + 2;

  skinnedVertexFn(i0, _s0);
  skinnedVertexFn(i1, _s1);
  skinnedVertexFn(i2, _s2);

  const valid = THREE.Triangle.getBarycoord(hitPointLocal, _s0, _s1, _s2, _bary);
  if (!valid) {
    return hitPointLocal.clone();
  }

  _b0.fromBufferAttribute(posAttr, i0);
  _b1.fromBufferAttribute(posAttr, i1);
  _b2.fromBufferAttribute(posAttr, i2);

  return new THREE.Vector3(
    _b0.x * _bary.x + _b1.x * _bary.y + _b2.x * _bary.z,
    _b0.y * _bary.x + _b1.y * _bary.y + _b2.y * _bary.z,
    _b0.z * _bary.x + _b1.z * _bary.y + _b2.z * _bary.z,
  );
}

/**
 * Cleans and normalizes 4 bone influences at `offset` so they are finite, >= 1e-4, and sum to 1.0.
 * If all 4 weights are zero, assigns 1.0 to `fallbackBone`.
 */
export function normalizeVertex4(
  indices: Uint16Array,
  weights: Float32Array,
  offset: number,
  fallbackBone: number,
): void {
  let sum = 0;
  for (let k = 0; k < 4; k += 1) {
    const raw = weights[offset + k]!;
    if (!Number.isFinite(raw) || raw < 1e-4) {
      weights[offset + k] = 0;
    } else {
      sum += raw;
    }
  }

  if (sum <= 0) {
    indices[offset] = fallbackBone;
    indices[offset + 1] = 0;
    indices[offset + 2] = 0;
    indices[offset + 3] = 0;
    weights[offset] = 1;
    weights[offset + 1] = 0;
    weights[offset + 2] = 0;
    weights[offset + 3] = 0;
    return;
  }

  const inv = 1 / sum;
  for (let k = 0; k < 4; k += 1) {
    weights[offset + k] = weights[offset + k]! * inv;
  }
}

export function getBoneWeightAt(
  indices: Uint16Array,
  weights: Float32Array,
  offset: number,
  boneIndex: number,
): number {
  let total = 0;
  for (let k = 0; k < 4; k += 1) {
    if (indices[offset + k] === boneIndex) {
      total += weights[offset + k]!;
    }
  }
  return total;
}

/**
 * Sets `boneIndex`'s weight at `offset` to `targetWeight` (clamped 0..1), scaling other
 * active influences proportionally so the 4 weights always sum to 1.0.
 * Redistributes freed weight onto `fallbackParentBone` if `boneIndex` was the sole influence.
 */
export function setBoneWeightAt(
  indices: Uint16Array,
  weights: Float32Array,
  offset: number,
  boneIndex: number,
  targetWeight: number,
  fallbackParentBone: number,
): void {
  const target = clamp(targetWeight, 0, 1);

  // Consolidate any duplicate slots for boneIndex into the first matching slot
  let slot = -1;
  for (let k = 0; k < 4; k += 1) {
    if (indices[offset + k] === boneIndex) {
      if (slot === -1) {
        slot = k;
      } else {
        weights[offset + slot] = weights[offset + slot]! + weights[offset + k]!;
        weights[offset + k] = 0;
        indices[offset + k] = 0;
      }
    }
  }

  if (target <= 1e-4) {
    if (slot !== -1) {
      weights[offset + slot] = 0;
    }
    normalizeVertex4(indices, weights, offset, fallbackParentBone);
    return;
  }

  if (target >= 1 - 1e-4) {
    const chosen = slot !== -1 ? slot : 0;
    for (let k = 0; k < 4; k += 1) {
      if (k === chosen) {
        indices[offset + k] = boneIndex;
        weights[offset + k] = 1;
      } else {
        indices[offset + k] = 0;
        weights[offset + k] = 0;
      }
    }
    return;
  }

  if (slot === -1) {
    // Evict the smallest-weight slot
    let minSlot = 0;
    let minW = weights[offset]!;
    for (let k = 1; k < 4; k += 1) {
      const w = weights[offset + k]!;
      if (w < minW) {
        minW = w;
        minSlot = k;
      }
    }
    slot = minSlot;
    indices[offset + slot] = boneIndex;
    weights[offset + slot] = 0;
  }

  let otherSum = 0;
  for (let k = 0; k < 4; k += 1) {
    if (k !== slot) {
      const w = weights[offset + k]!;
      if (Number.isFinite(w) && w > 1e-4) {
        otherSum += w;
      } else {
        weights[offset + k] = 0;
      }
    }
  }

  const remaining = 1 - target;
  if (otherSum > 1e-6) {
    const scale = remaining / otherSum;
    for (let k = 0; k < 4; k += 1) {
      if (k !== slot) {
        weights[offset + k] = weights[offset + k]! * scale;
      }
    }
    weights[offset + slot] = target;
  } else if (fallbackParentBone !== boneIndex) {
    const parentSlot = (slot + 1) % 4;
    for (let k = 0; k < 4; k += 1) {
      if (k === slot) {
        indices[offset + k] = boneIndex;
        weights[offset + k] = target;
      } else if (k === parentSlot) {
        indices[offset + k] = fallbackParentBone;
        weights[offset + k] = remaining;
      } else {
        indices[offset + k] = 0;
        weights[offset + k] = 0;
      }
    }
  } else {
    // Sole root bone with no distinct parent: must stay 1.0
    for (let k = 0; k < 4; k += 1) {
      if (k === slot) {
        indices[offset + k] = boneIndex;
        weights[offset + k] = 1;
      } else {
        indices[offset + k] = 0;
        weights[offset + k] = 0;
      }
    }
  }

  normalizeVertex4(indices, weights, offset, fallbackParentBone);
}

/**
 * Applies a single brush dab (and optional X-mirrored dab) to welded vertices within `radius`.
 * Returns a deduplicated `Int32Array` of modified welded vertex indices.
 */
export function applyWeightBrushDab(
  params: BrushDabParams,
  meshData: WeldedSkinData,
): Int32Array {
  const effStrength = computeEffectiveStrength(params.strength, params.pressure, params.pointerType);
  if (effStrength <= 0 || params.radius <= 0 || meshData.weldedCount <= 0) {
    return new Int32Array(0);
  }

  const radiusSq = params.radius * params.radius;
  const invRadiusSq = 1 / radiusSq;
  const { weldedCount, weldedPositions, neighbors, weldedIndices, weldedWeights } = meshData;
  const modified = new Set<number>();

  const runDab = (cx: number, cy: number, cz: number, targetBone: number, fallbackBone: number) => {
    const updates: Array<{ wIdx: number; nextW: number }> = [];

    for (let wIdx = 0; wIdx < weldedCount; wIdx += 1) {
      const pBase = wIdx * 3;
      const dx = weldedPositions[pBase]! - cx;
      const dy = weldedPositions[pBase + 1]! - cy;
      const dz = weldedPositions[pBase + 2]! - cz;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq >= radiusSq) continue;

      const t = 1 - distSq * invRadiusSq;
      const falloff = t * t;
      const alpha = clamp(effStrength * falloff, 0, 1);
      if (alpha <= 0) continue;

      const offset = wIdx * 4;
      const currentW = getBoneWeightAt(weldedIndices, weldedWeights, offset, targetBone);
      let nextW = currentW;

      if (params.mode === 'add') {
        nextW = Math.min(1, currentW + alpha);
      } else if (params.mode === 'subtract') {
        nextW = Math.max(0, currentW - alpha);
      } else {
        const nbrs = neighbors[wIdx]!;
        if (nbrs.length === 0) continue;
        let sum = 0;
        for (let i = 0; i < nbrs.length; i += 1) {
          sum += getBoneWeightAt(weldedIndices, weldedWeights, nbrs[i]! * 4, targetBone);
        }
        const avg = sum / nbrs.length;
        nextW = currentW + (avg - currentW) * alpha;
      }

      if (Math.abs(nextW - currentW) > 1e-6) {
        updates.push({ wIdx, nextW });
      }
    }

    for (let i = 0; i < updates.length; i += 1) {
      const { wIdx, nextW } = updates[i]!;
      setBoneWeightAt(weldedIndices, weldedWeights, wIdx * 4, targetBone, nextW, fallbackBone);
      modified.add(wIdx);
    }
  };

  runDab(
    params.hitLocal.x,
    params.hitLocal.y,
    params.hitLocal.z,
    params.boneIndex,
    params.fallbackParentBoneIndex,
  );

  if (params.mirrorX && params.mirrorBoneIndex != null) {
    runDab(
      -params.hitLocal.x,
      params.hitLocal.y,
      params.hitLocal.z,
      params.mirrorBoneIndex,
      params.mirrorFallbackParentBoneIndex ?? params.fallbackParentBoneIndex,
    );
  }

  return Int32Array.from(modified);
}
