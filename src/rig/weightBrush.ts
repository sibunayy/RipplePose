import * as THREE from 'three';

export type WeightBrushMode = 'add' | 'subtract' | 'smooth';

export const DEFAULT_BRUSH_RADIUS = 0.035;
export const DEFAULT_BRUSH_STRENGTH = 0.25;
export const DEFAULT_BRUSH_MIRROR_X = false;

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
  /** Welded vertex indices of the hit triangle for geodesic BFS seeding. */
  hitTriangle?: [number, number, number] | null;
  /** Unit surface normal at the hit point in bind-pose local space for backface rejection. */
  hitNormal?: THREE.Vector3 | null;
}

export interface SurfaceWeldGraph {
  weldedCount: number;
  renderToWelded: Int32Array;
  weldedToRender: Int32Array[];
  weldedPositions: Float32Array;
  weldedNormals: Float32Array;
  neighbors: Int32Array[];
}

export interface WeldedSkinData {
  weldedCount: number;
  weldedPositions: Float32Array;
  weldedNormals?: Float32Array;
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
      weldedNormals: new Float32Array(0),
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

  // Compute unit normals per welded vertex (from geometry normals if present, else from triangles)
  const weldedNormals = new Float32Array(weldedCount * 3);
  const normAttr = geometry.getAttribute('normal');
  if (normAttr && normAttr.count === vCount) {
    for (let v = 0; v < vCount; v += 1) {
      const w = renderToWelded[v]! * 3;
      weldedNormals[w] = weldedNormals[w]! + normAttr.getX(v);
      weldedNormals[w + 1] = weldedNormals[w + 1]! + normAttr.getY(v);
      weldedNormals[w + 2] = weldedNormals[w + 2]! + normAttr.getZ(v);
    }
  } else {
    for (let t = 0; t < triCount; t += 1) {
      const base = t * 3;
      const i0 = indexAttr ? indexAttr.getX(base) : base;
      const i1 = indexAttr ? indexAttr.getX(base + 1) : base + 1;
      const i2 = indexAttr ? indexAttr.getX(base + 2) : base + 2;
      if (i0 >= vCount || i1 >= vCount || i2 >= vCount) continue;
      const w0 = renderToWelded[i0]!;
      const w1 = renderToWelded[i1]!;
      const w2 = renderToWelded[i2]!;
      const ax = weldedPositions[w1 * 3]! - weldedPositions[w0 * 3]!;
      const ay = weldedPositions[w1 * 3 + 1]! - weldedPositions[w0 * 3 + 1]!;
      const az = weldedPositions[w1 * 3 + 2]! - weldedPositions[w0 * 3 + 2]!;
      const bx = weldedPositions[w2 * 3]! - weldedPositions[w0 * 3]!;
      const by = weldedPositions[w2 * 3 + 1]! - weldedPositions[w0 * 3 + 1]!;
      const bz = weldedPositions[w2 * 3 + 2]! - weldedPositions[w0 * 3 + 2]!;
      const nx = ay * bz - az * by;
      const ny = az * bx - ax * bz;
      const nz = ax * by - ay * bx;
      for (const w of [w0, w1, w2]) {
        const wb = w * 3;
        weldedNormals[wb] = weldedNormals[wb]! + nx;
        weldedNormals[wb + 1] = weldedNormals[wb + 1]! + ny;
        weldedNormals[wb + 2] = weldedNormals[wb + 2]! + nz;
      }
    }
  }

  for (let w = 0; w < weldedCount; w += 1) {
    const wb = w * 3;
    const nx = weldedNormals[wb]!;
    const ny = weldedNormals[wb + 1]!;
    const nz = weldedNormals[wb + 2]!;
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-8) {
      const inv = 1 / len;
      weldedNormals[wb] = nx * inv;
      weldedNormals[wb + 1] = ny * inv;
      weldedNormals[wb + 2] = nz * inv;
    } else {
      weldedNormals[wb] = 0;
      weldedNormals[wb + 1] = 1;
      weldedNormals[wb + 2] = 0;
    }
  }

  return {
    weldedCount,
    renderToWelded,
    weldedToRender,
    weldedPositions,
    weldedNormals,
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

interface HeapNode {
  wIdx: number;
  dist: number;
}

function heapPush(heap: HeapNode[], node: HeapNode): void {
  heap.push(node);
  let i = heap.length - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (heap[p]!.dist <= heap[i]!.dist) break;
    const tmp = heap[p]!;
    heap[p] = heap[i]!;
    heap[i] = tmp;
    i = p;
  }
}

function heapPop(heap: HeapNode[]): HeapNode | undefined {
  if (heap.length === 0) return undefined;
  const top = heap[0]!;
  const last = heap.pop()!;
  if (heap.length > 0) {
    heap[0] = last;
    let i = 0;
    const n = heap.length;
    while (true) {
      let smallest = i;
      const l = 2 * i + 1;
      const r = 2 * i + 2;
      if (l < n && heap[l]!.dist < heap[smallest]!.dist) smallest = l;
      if (r < n && heap[r]!.dist < heap[smallest]!.dist) smallest = r;
      if (smallest === i) break;
      const tmp = heap[i]!;
      heap[i] = heap[smallest]!;
      heap[smallest] = tmp;
      i = smallest;
    }
  }
  return top;
}

/**
 * Applies a single geodesic front-facing brush dab (and optional X-mirrored dab)
 * to welded vertices within `radius` along the mesh surface.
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

  const radius = params.radius;
  const invRadius = 1 / radius;
  const { weldedCount, weldedPositions, weldedNormals, neighbors, weldedIndices, weldedWeights } = meshData;
  const modified = new Set<number>();

  const runDab = (
    cx: number,
    cy: number,
    cz: number,
    targetBone: number,
    fallbackBone: number,
    seedTriangle: [number, number, number] | null | undefined,
    hitNormal: THREE.Vector3 | null | undefined,
  ) => {
    const distMap = new Map<number, number>();
    const heap: HeapNode[] = [];

    // 1. Seed geodesic BFS from hit triangle vertices (or nearest vertex fallback)
    if (seedTriangle) {
      for (let k = 0; k < 3; k += 1) {
        const w = seedTriangle[k]!;
        if (w < 0 || w >= weldedCount) continue;
        const pBase = w * 3;
        const d = Math.hypot(
          weldedPositions[pBase]! - cx,
          weldedPositions[pBase + 1]! - cy,
          weldedPositions[pBase + 2]! - cz,
        );
        if (d < radius && d < (distMap.get(w) ?? Infinity)) {
          distMap.set(w, d);
          heapPush(heap, { wIdx: w, dist: d });
        }
      }
    }

    if (heap.length === 0) {
      let bestW = -1;
      let bestD = radius;
      for (let w = 0; w < weldedCount; w += 1) {
        const pBase = w * 3;
        const d = Math.hypot(
          weldedPositions[pBase]! - cx,
          weldedPositions[pBase + 1]! - cy,
          weldedPositions[pBase + 2]! - cz,
        );
        if (d < bestD) {
          bestD = d;
          bestW = w;
        }
      }
      if (bestW >= 0) {
        distMap.set(bestW, bestD);
        heapPush(heap, { wIdx: bestW, dist: bestD });
      }
    }

    // 2. Geodesic Dijkstra expansion over welded mesh edges
    while (heap.length > 0) {
      const top = heapPop(heap)!;
      const u = top.wIdx;
      const dU = top.dist;
      if (dU > (distMap.get(u) ?? Infinity)) continue;

      const uBase = u * 3;
      const ux = weldedPositions[uBase]!;
      const uy = weldedPositions[uBase + 1]!;
      const uz = weldedPositions[uBase + 2]!;
      const nbrs = neighbors[u];
      if (!nbrs) continue;

      for (let i = 0; i < nbrs.length; i += 1) {
        const v = nbrs[i]!;
        const vBase = v * 3;
        const edgeLen = Math.hypot(
          weldedPositions[vBase]! - ux,
          weldedPositions[vBase + 1]! - uy,
          weldedPositions[vBase + 2]! - uz,
        );
        const nextD = dU + edgeLen;
        if (nextD < radius && nextD < (distMap.get(v) ?? Infinity)) {
          distMap.set(v, nextD);
          heapPush(heap, { wIdx: v, dist: nextD });
        }
      }
    }

    // 3. Evaluate falloff + front-facing normal filter
    const updates: Array<{ wIdx: number; nextW: number }> = [];
    const checkNormals = Boolean(hitNormal && weldedNormals && weldedNormals.length >= weldedCount * 3);

    for (const [wIdx, gDist] of distMap) {
      if (gDist >= radius) continue;

      if (checkNormals) {
        const nBase = wIdx * 3;
        const dot =
          weldedNormals![nBase]! * hitNormal!.x +
          weldedNormals![nBase + 1]! * hitNormal!.y +
          weldedNormals![nBase + 2]! * hitNormal!.z;
        if (dot < 0.1) continue;
      }

      const normD = gDist * invRadius;
      const t = 1 - normD * normD;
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
    params.hitTriangle,
    params.hitNormal,
  );

  if (params.mirrorX && params.mirrorBoneIndex != null) {
    const mirrorNormal = params.hitNormal
      ? new THREE.Vector3(-params.hitNormal.x, params.hitNormal.y, params.hitNormal.z)
      : null;
    runDab(
      -params.hitLocal.x,
      params.hitLocal.y,
      params.hitLocal.z,
      params.mirrorBoneIndex,
      params.mirrorFallbackParentBoneIndex ?? params.fallbackParentBoneIndex,
      null,
      mirrorNormal,
    );
  }

  return Int32Array.from(modified);
}
