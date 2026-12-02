import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AutoRigMarkerId, AutoRigMarkers, Vec3 } from '../doc/types';
import { AUTO_RIG_MARKER_IDS } from '../doc/types';
import { HUMAN_PARENT, type HumanBone } from './humanBones';

export type AutoRigPreset = 'humanoid' | 'chain';

export interface AutoRigChainNode {
  id: string;
  label: string;
  pos: Vec3;
}

export interface AutoRigExtraNode {
  id: string;
  label: string;
  parentBone: HumanBone;
  pos: Vec3;
}

export interface AutoRigConfig {
  preset: AutoRigPreset;
  chainNodes?: AutoRigChainNode[];
  extraNodes?: AutoRigExtraNode[];
  removedMarkers?: AutoRigMarkerId[];
}

export type AutoRigMarkersWithConfig = AutoRigMarkers & {
  __preset?: AutoRigPreset;
  __chainNodes?: AutoRigChainNode[];
  __extraNodes?: AutoRigExtraNode[];
  __removedMarkers?: AutoRigMarkerId[];
};

export const CHAIN_VRM_BONES: readonly HumanBone[] = [
  'hips',
  'spine',
  'chest',
  'upperChest',
  'neck',
  'head',
] as const;

export function getAutoRigConfig(markers: AutoRigMarkers): AutoRigConfig {
  const m = markers as AutoRigMarkersWithConfig;
  return {
    preset: m.__preset === 'chain' ? 'chain' : 'humanoid',
    chainNodes: Array.isArray(m.__chainNodes) ? m.__chainNodes : undefined,
    extraNodes: Array.isArray(m.__extraNodes) ? m.__extraNodes : undefined,
    removedMarkers: Array.isArray(m.__removedMarkers) ? m.__removedMarkers : undefined,
  };
}

export function withAutoRigConfig(markers: AutoRigMarkers, config: AutoRigConfig): AutoRigMarkers {
  const out: AutoRigMarkersWithConfig = { ...markers };
  out.__preset = config.preset;
  if (config.chainNodes && config.chainNodes.length > 0) {
    out.__chainNodes = config.chainNodes.map((n) => ({
      id: n.id,
      label: n.label,
      pos: [n.pos[0], n.pos[1], n.pos[2]],
    }));
  } else {
    delete out.__chainNodes;
  }
  if (config.extraNodes && config.extraNodes.length > 0) {
    out.__extraNodes = config.extraNodes.map((n) => ({
      id: n.id,
      label: n.label,
      parentBone: n.parentBone,
      pos: [n.pos[0], n.pos[1], n.pos[2]],
    }));
  } else {
    delete out.__extraNodes;
  }
  if (config.removedMarkers && config.removedMarkers.length > 0) {
    out.__removedMarkers = [...config.removedMarkers];
  } else {
    delete out.__removedMarkers;
  }
  return out;
}

function relabelChainNodes(nodes: AutoRigChainNode[]): AutoRigChainNode[] {
  return nodes.map((n, i) => ({
    id: `node_${i}`,
    label: i === 0 ? 'Root' : i === nodes.length - 1 ? 'Tip' : `Node ${i + 1}`,
    pos: [n.pos[0], n.pos[1], n.pos[2]],
  }));
}

/**
 * Estimates `count` (default 6) evenly spaced linear chain markers along the mesh's longest axis
 * in `root`-local space.
 */
export function estimateChainAutoRigMarkers(root: THREE.Object3D, count = 6): AutoRigChainNode[] {
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(root);
  const rootWorldInv = new THREE.Matrix4().copy(root.matrixWorld).invert();

  const empty = box.isEmpty();
  const min = empty ? new THREE.Vector3(-0.15, 0, -0.5) : box.min.clone().applyMatrix4(rootWorldInv);
  const max = empty ? new THREE.Vector3(0.15, 0.3, 0.5) : box.max.clone().applyMatrix4(rootWorldInv);

  const bMin: Vec3 = [Math.min(min.x, max.x), Math.min(min.y, max.y), Math.min(min.z, max.z)];
  const bMax: Vec3 = [Math.max(min.x, max.x), Math.max(min.y, max.y), Math.max(min.z, max.z)];
  return buildChainNodesFromBounds(bMin, bMax, count);
}

export function estimateChainNodesFromMarkers(markers: AutoRigMarkers, count = 6): AutoRigChainNode[] {
  const bMin: Vec3 = [Infinity, Infinity, Infinity];
  const bMax: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const id of AUTO_RIG_MARKER_IDS) {
    const p = markers[id];
    if (!p) continue;
    for (let k = 0; k < 3; k++) {
      if (p[k]! < bMin[k]!) bMin[k] = p[k]!;
      if (p[k]! > bMax[k]!) bMax[k] = p[k]!;
    }
  }
  if (!Number.isFinite(bMin[0])) {
    return buildChainNodesFromBounds([-0.2, 0, -0.5], [0.2, 0.4, 0.5], count);
  }
  return buildChainNodesFromBounds(bMin, bMax, count);
}

function buildChainNodesFromBounds(bMin: Vec3, bMax: Vec3, count: number): AutoRigChainNode[] {
  const n = Math.max(2, Math.floor(count));
  const spanX = Math.max(bMax[0] - bMin[0], 1e-4);
  const spanY = Math.max(bMax[1] - bMin[1], 1e-4);
  const spanZ = Math.max(bMax[2] - bMin[2], 1e-4);
  const cx = (bMin[0] + bMax[0]) * 0.5;
  const cy = (bMin[1] + bMax[1]) * 0.5;
  const cz = (bMin[2] + bMax[2]) * 0.5;

  const axis = spanY >= spanX && spanY >= spanZ ? 1 : spanZ >= spanX ? 2 : 0;
  const nodes: AutoRigChainNode[] = [];
  for (let i = 0; i < n; i++) {
    const t = 0.08 + (0.84 * i) / (n - 1);
    const pos: Vec3 = [cx, cy, cz];
    pos[axis] = bMin[axis]! + (bMax[axis]! - bMin[axis]!) * t;
    nodes.push({ id: `node_${i}`, label: '', pos });
  }
  return relabelChainNodes(nodes);
}

export function addAutoRigNode(markers: AutoRigMarkers): { markers: AutoRigMarkers; addedId: string } {
  const cfg = getAutoRigConfig(markers);
  if (cfg.preset === 'chain') {
    const cur = cfg.chainNodes && cfg.chainNodes.length >= 2
      ? cfg.chainNodes.map((n) => ({ ...n, pos: [...n.pos] as Vec3 }))
      : estimateChainNodesFromMarkers(markers, 6);
    const last = cur[cur.length - 1]!;
    const prev = cur[cur.length - 2]!;
    const mid: Vec3 = [
      (prev.pos[0] + last.pos[0]) * 0.5,
      (prev.pos[1] + last.pos[1]) * 0.5,
      (prev.pos[2] + last.pos[2]) * 0.5,
    ];
    const nextList = [...cur.slice(0, -1), { id: '', label: '', pos: mid }, last];
    const relabeled = relabelChainNodes(nextList);
    const addedId = relabeled[relabeled.length - 2]!.id;
    return {
      markers: withAutoRigConfig(markers, { ...cfg, chainNodes: relabeled }),
      addedId,
    };
  }

  // Humanoid: restore removed marker first if any, else add an extra tail/branch node
  const removed = cfg.removedMarkers ? [...cfg.removedMarkers] : [];
  if (removed.length > 0) {
    const restored = removed.pop()!;
    return {
      markers: withAutoRigConfig(markers, { ...cfg, removedMarkers: removed }),
      addedId: restored,
    };
  }

  const extras = cfg.extraNodes ? [...cfg.extraNodes] : [];
  const idx = extras.length + 1;
  const groin = markers.groin;
  const addedId = `extra_${idx}`;
  extras.push({
    id: addedId,
    label: `Extra ${idx}`,
    parentBone: 'hips',
    pos: [groin[0], groin[1] + 0.02, groin[2] - 0.16 * idx],
  });
  return {
    markers: withAutoRigConfig(markers, { ...cfg, extraNodes: extras }),
    addedId,
  };
}

export function removeAutoRigNode(markers: AutoRigMarkers, nodeId?: string): AutoRigMarkers {
  const cfg = getAutoRigConfig(markers);
  if (cfg.preset === 'chain') {
    const cur = cfg.chainNodes && cfg.chainNodes.length >= 2
      ? cfg.chainNodes.map((n) => ({ ...n, pos: [...n.pos] as Vec3 }))
      : estimateChainNodesFromMarkers(markers, 6);
    if (cur.length <= 2) return markers;
    let removeIdx = cur.length - 2; // default: remove last interior node (preserve Root & Tip)
    if (nodeId) {
      const found = cur.findIndex((n) => n.id === nodeId);
      if (found > 0) removeIdx = found;
    }
    const nextList = cur.filter((_, i) => i !== removeIdx);
    return withAutoRigConfig(markers, { ...cfg, chainNodes: relabelChainNodes(nextList) });
  }

  const extras = cfg.extraNodes ? [...cfg.extraNodes] : [];
  if (extras.length > 0) {
    if (nodeId) {
      const idx = extras.findIndex((n) => n.id === nodeId);
      if (idx >= 0) extras.splice(idx, 1);
      else extras.pop();
    } else {
      extras.pop();
    }
    return withAutoRigConfig(markers, { ...cfg, extraNodes: extras });
  }

  return markers;
}

/**
 * Full 13-marker guided auto-rig placement order.
 */
export const AUTO_RIG_STEPS: readonly AutoRigMarkerId[] = AUTO_RIG_MARKER_IDS;

/**
 * Mirrored 8-step guided sequence when `mirrorX` is enabled:
 * placing each `left*` marker automatically mirrors X to its `right*` pair.
 */
export const AUTO_RIG_MIRRORED_STEPS: readonly AutoRigMarkerId[] = [
  'chin',
  'neck',
  'groin',
  'leftShoulder',
  'leftElbow',
  'leftWrist',
  'leftKnee',
  'leftAnkle',
] as const;

export interface AutoRigMarkerMeta {
  label: string;
  hint: string;
  mirror?: AutoRigMarkerId;
  color: string;
  thicknessCap: number;
}

export const AUTO_RIG_MARKER_META: Record<AutoRigMarkerId, AutoRigMarkerMeta> = {
  chin: {
    label: 'Chin',
    hint: 'Bottom of the chin',
    color: '#f59e0b',
    thicknessCap: 0.25,
  },
  neck: {
    label: 'Neck',
    hint: 'Base of the neck / collarbone',
    color: '#fbbf24',
    thicknessCap: 0.25,
  },
  groin: {
    label: 'Groin',
    hint: 'Centre of the hips / pelvis',
    color: '#10b981',
    thicknessCap: 0.45,
  },
  leftShoulder: {
    label: 'Left Shoulder',
    hint: 'Shoulder joint',
    mirror: 'rightShoulder',
    color: '#3b82f6',
    thicknessCap: 0.28,
  },
  rightShoulder: {
    label: 'Right Shoulder',
    hint: 'Shoulder joint',
    mirror: 'leftShoulder',
    color: '#ec4899',
    thicknessCap: 0.28,
  },
  leftElbow: {
    label: 'Left Elbow',
    hint: 'Middle of the elbow',
    mirror: 'rightElbow',
    color: '#38bdf8',
    thicknessCap: 0.18,
  },
  rightElbow: {
    label: 'Right Elbow',
    hint: 'Middle of the elbow',
    mirror: 'leftElbow',
    color: '#f472b6',
    thicknessCap: 0.18,
  },
  leftWrist: {
    label: 'Left Wrist',
    hint: 'Wrist joint',
    mirror: 'rightWrist',
    color: '#22d3ee',
    thicknessCap: 0.14,
  },
  rightWrist: {
    label: 'Right Wrist',
    hint: 'Wrist joint',
    mirror: 'leftWrist',
    color: '#fb7185',
    thicknessCap: 0.14,
  },
  leftKnee: {
    label: 'Left Knee',
    hint: 'Middle of the knee',
    mirror: 'rightKnee',
    color: '#6366f1',
    thicknessCap: 0.22,
  },
  rightKnee: {
    label: 'Right Knee',
    hint: 'Middle of the knee',
    mirror: 'leftKnee',
    color: '#e879f9',
    thicknessCap: 0.22,
  },
  leftAnkle: {
    label: 'Left Ankle',
    hint: 'Ankle joint',
    mirror: 'rightAnkle',
    color: '#818cf8',
    thicknessCap: 0.18,
  },
  rightAnkle: {
    label: 'Right Ankle',
    hint: 'Ankle joint',
    mirror: 'leftAnkle',
    color: '#c084fc',
    thicknessCap: 0.18,
  },
};

export function mirrorMarkerPosition(pos: Vec3): Vec3 {
  return [-pos[0], pos[1], pos[2]];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Estimates anatomically realistic default auto-rig markers from the character's
 * world bounding box, returned in `root`-local space and clamped inside the bounds.
 */
export function estimateDefaultAutoRigMarkers(root: THREE.Object3D): AutoRigMarkers {
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(root);
  const rootWorldInv = new THREE.Matrix4().copy(root.matrixWorld).invert();

  const empty = box.isEmpty();
  const minX = empty ? -0.4 : box.min.x;
  const maxX = empty ? 0.4 : box.max.x;
  const minY = empty ? 0 : box.min.y;
  const maxY = empty ? 1.7 : box.max.y;
  const minZ = empty ? -0.15 : box.min.z;
  const maxZ = empty ? 0.15 : box.max.z;

  const H = Math.max(maxY - minY, 1e-3);
  const halfW = Math.max((maxX - minX) * 0.5, 0.05);
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;

  const epsX = Math.min(0.01, halfW * 0.05);
  const epsY = Math.min(0.01, H * 0.02);
  const epsZ = Math.min(0.01, Math.max((maxZ - minZ) * 0.05, 1e-4));

  const shoulderX = Math.min(0.11 * H, halfW * 0.72);
  const elbowX = Math.min(0.26 * H, halfW * 0.82);
  const wristX = Math.min(0.42 * H, halfW * 0.94);
  const legX = Math.min(0.065 * H, halfW * 0.5);

  const tmp = new THREE.Vector3();
  const place = (dx: number, ratioY: number, dz = 0): Vec3 => {
    const wx = clamp(cx + dx, minX + epsX, maxX - epsX);
    const wy = clamp(minY + ratioY * H, minY + epsY, maxY - epsY);
    const wz = clamp(cz + dz, minZ + epsZ, maxZ - epsZ);
    tmp.set(wx, wy, wz).applyMatrix4(rootWorldInv);
    return [tmp.x, tmp.y, tmp.z];
  };

  return {
    chin: place(0, 0.87),
    neck: place(0, 0.81),
    groin: place(0, 0.48),
    leftShoulder: place(shoulderX, 0.80),
    rightShoulder: place(-shoulderX, 0.80),
    leftElbow: place(elbowX, 0.78),
    rightElbow: place(-elbowX, 0.78),
    leftWrist: place(wristX, 0.76),
    rightWrist: place(-wristX, 0.76),
    leftKnee: place(legX, 0.27),
    rightKnee: place(-legX, 0.27),
    leftAnkle: place(legX, 0.045),
    rightAnkle: place(-legX, 0.045),
  };
}

/**
 * Front-to-back midpoint raycaster: finds the front entry hit and the matching exit hit
 * within `thicknessCap` metres, returning their midpoint in character-root local space.
 * Falls back to offsetting slightly inward along `-normal` on a single hit.
 */
export function raycastMeshMidpoint(
  raycaster: THREE.Raycaster,
  meshes: THREE.Mesh[],
  rootWorldInverse: THREE.Matrix4,
  thicknessCap = 0.45,
): Vec3 | null {
  if (meshes.length === 0) return null;

  const savedSides: Array<{ mat: THREE.Material; side: THREE.Side }> = [];
  const seenMats = new Set<THREE.Material>();

  for (const mesh of meshes) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (mat && !seenMats.has(mat)) {
        seenMats.add(mat);
        savedSides.push({ mat, side: mat.side });
        mat.side = THREE.DoubleSide;
      }
    }
  }

  try {
    const hits = raycaster.intersectObjects(meshes, false);
    if (hits.length === 0) return null;

    hits.sort((a, b) => a.distance - b.distance);
    const hit0 = hits[0]!;
    let hit1: THREE.Intersection | null = null;

    for (let i = 1; i < hits.length; i++) {
      const candidate = hits[i]!;
      const dist = hit0.point.distanceTo(candidate.point);
      if (dist > 0.005 && dist <= thicknessCap) {
        hit1 = candidate;
        break;
      }
    }

    const result = new THREE.Vector3();
    if (hit1) {
      result.addVectors(hit0.point, hit1.point).multiplyScalar(0.5);
    } else if (hit0.face) {
      const worldNormal = hit0.face.normal
        .clone()
        .transformDirection(hit0.object.matrixWorld)
        .normalize();
      if (worldNormal.dot(raycaster.ray.direction) > 0) {
        worldNormal.negate();
      }
      result.copy(hit0.point).addScaledVector(worldNormal, -0.03);
    } else {
      result.copy(hit0.point).addScaledVector(raycaster.ray.direction, 0.03);
    }

    result.applyMatrix4(rootWorldInverse);
    return [result.x, result.y, result.z];
  } finally {
    for (const { mat, side } of savedSides) {
      mat.side = side;
    }
  }
}

/**
 * Applies a marker placement, optionally mirroring across X and enforcing
 * anatomical `+X = left`, `-X = right` convention when `mirrorX` is enabled.
 */
export function resolveMirroredMarkerPlacement(
  activeMarker: AutoRigMarkerId,
  hitPos: Vec3,
  mirrorX: boolean,
  current: AutoRigMarkers,
): AutoRigMarkers {
  const next: AutoRigMarkers = { ...current };
  const meta = AUTO_RIG_MARKER_META[activeMarker];

  if (mirrorX && meta.mirror) {
    const isLeft = activeMarker.startsWith('left');
    const leftKey = isLeft ? activeMarker : meta.mirror;
    const rightKey = isLeft ? meta.mirror : activeMarker;
    const absX = Math.abs(hitPos[0]);
    next[leftKey] = [absX, hitPos[1], hitPos[2]];
    next[rightKey] = [-absX, hitPos[1], hitPos[2]];
    return next;
  }

  next[activeMarker] = [hitPos[0], hitPos[1], hitPos[2]];
  return next;
}

export interface WeldGraph {
  weldedCount: number;
  renderToWelded: Int32Array;
  weldedPositions: Float32Array;
  neighbors: Int32Array[];
}

function addUndirectedEdge(adj: number[][], a: number, b: number): void {
  if (a === b) return;
  const listA = adj[a]!;
  if (!listA.includes(b)) listA.push(b);
  const listB = adj[b]!;
  if (!listB.includes(a)) listB.push(a);
}

/**
 * Groups duplicate UV/normal seam vertices at `cellMeters` resolution and builds
 * a deduplicated 1-ring triangle edge adjacency list in O(V + T) time.
 */
export function buildWeldGraph(
  geometry: THREE.BufferGeometry,
  cellMeters = 1e-4,
): WeldGraph {
  const posAttr = geometry.getAttribute('position');
  if (!posAttr || posAttr.count === 0) {
    return {
      weldedCount: 0,
      renderToWelded: new Int32Array(0),
      weldedPositions: new Float32Array(0),
      neighbors: [],
    };
  }

  const vertexCount = posAttr.count;
  const renderToWelded = new Int32Array(vertexCount);
  const invCell = 1 / Math.max(cellMeters, 1e-7);
  const cellMap = new Map<string, number>();
  const weldedPosList: number[] = [];
  let weldedCount = 0;

  for (let i = 0; i < vertexCount; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const ix = Math.round(x * invCell);
    const iy = Math.round(y * invCell);
    const iz = Math.round(z * invCell);
    const key = `${ix},${iy},${iz}`;

    let wId = cellMap.get(key);
    if (wId === undefined) {
      wId = weldedCount++;
      cellMap.set(key, wId);
      weldedPosList.push(x, y, z);
    }
    renderToWelded[i] = wId;
  }

  const weldedPositions = new Float32Array(weldedPosList);
  const adj: number[][] = Array.from({ length: weldedCount }, () => []);

  const indexAttr = geometry.getIndex();
  if (indexAttr) {
    const count = indexAttr.count;
    for (let i = 0; i + 2 < count; i += 3) {
      const wa = renderToWelded[indexAttr.getX(i)]!;
      const wb = renderToWelded[indexAttr.getX(i + 1)]!;
      const wc = renderToWelded[indexAttr.getX(i + 2)]!;
      addUndirectedEdge(adj, wa, wb);
      addUndirectedEdge(adj, wb, wc);
      addUndirectedEdge(adj, wc, wa);
    }
  } else {
    for (let i = 0; i + 2 < vertexCount; i += 3) {
      const wa = renderToWelded[i]!;
      const wb = renderToWelded[i + 1]!;
      const wc = renderToWelded[i + 2]!;
      addUndirectedEdge(adj, wa, wb);
      addUndirectedEdge(adj, wb, wc);
      addUndirectedEdge(adj, wc, wa);
    }
  }

  const neighbors = adj.map((list) => Int32Array.from(list));
  return { weldedCount, renderToWelded, weldedPositions, neighbors };
}

function isObjectVisibleInHierarchy(obj: THREE.Object3D, stopAt: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    if (cur === stopAt) break;
    cur = cur.parent;
  }
  return true;
}

/**
 * Traverses visible meshes under `root`, bakes their transforms relative to `root`,
 * normalizes attributes (`position`, `normal`, `uv`), and merges them with material groups.
 */
export function mergeMeshesForAutoRig(root: THREE.Object3D): {
  geometry: THREE.BufferGeometry;
  materials: THREE.Material[];
} {
  root.updateWorldMatrix(true, true);
  const rootWorldInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const relMatrix = new THREE.Matrix4();

  const geoms: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  let fallbackMaterial: THREE.MeshStandardMaterial | null = null;
  const getFallbackMaterial = () => {
    if (!fallbackMaterial) {
      fallbackMaterial = new THREE.MeshStandardMaterial({ color: 0xcccccc });
    }
    return fallbackMaterial;
  };

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (!isObjectVisibleInHierarchy(obj, root)) return;

    const srcGeom = obj.geometry;
    const posAttr = srcGeom?.getAttribute('position');
    if (!srcGeom || !posAttr || posAttr.count === 0) return;

    const geom = srcGeom.clone();
    relMatrix.multiplyMatrices(rootWorldInv, obj.matrixWorld);
    geom.applyMatrix4(relMatrix);

    // Strip any attributes other than position, normal, uv so mergeGeometries never fails
    for (const attrName of Object.keys(geom.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
        geom.deleteAttribute(attrName);
      }
    }

    if (!geom.getAttribute('normal')) {
      geom.computeVertexNormals();
    }
    if (!geom.getAttribute('uv')) {
      const count = geom.getAttribute('position').count;
      geom.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }

    if (!geom.getIndex()) {
      const count = geom.getAttribute('position').count;
      const indices = new Uint32Array(count);
      for (let i = 0; i < count; i++) indices[i] = i;
      geom.setIndex(new THREE.BufferAttribute(indices, 1));
    }

    const mat = Array.isArray(obj.material)
      ? (obj.material[0] ?? getFallbackMaterial())
      : (obj.material ?? getFallbackMaterial());

    geoms.push(geom);
    materials.push(mat);
  });

  if (geoms.length === 0) {
    const empty = new THREE.BufferGeometry();
    empty.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
    empty.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(0), 3));
    empty.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(0), 2));
    return { geometry: empty, materials: [getFallbackMaterial()] };
  }

  const merged = mergeGeometries(geoms, true);
  for (const g of geoms) g.dispose();

  if (!merged) {
    throw new Error('Failed to merge meshes for auto-rigging.');
  }

  return { geometry: merged, materials };
}

export const AUTO_RIG_BONES: readonly HumanBone[] = [
  'hips',
  'spine',
  'chest',
  'upperChest',
  'neck',
  'head',
  'leftShoulder',
  'leftUpperArm',
  'leftLowerArm',
  'leftHand',
  'rightShoulder',
  'rightUpperArm',
  'rightLowerArm',
  'rightHand',
  'leftUpperLeg',
  'leftLowerLeg',
  'leftFoot',
  'leftToes',
  'rightUpperLeg',
  'rightLowerLeg',
  'rightFoot',
  'rightToes',
] as const;

export interface AutoRigBuildResult {
  root: THREE.Group;
  skinnedMesh: THREE.SkinnedMesh;
  skeleton: THREE.Skeleton;
  bones: Partial<Record<HumanBone, THREE.Bone>>;
  boneOrder: HumanBone[];
  weldGraph: WeldGraph;
  skinIndices: Uint16Array;
  skinWeights: Float32Array;
}

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function distVec3(a: Vec3, b: Vec3): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function projectTip(from: Vec3, to: Vec3, scaleLen: number, minLen = 0.05): Vec3 {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (len < 1e-5) {
    return [to[0], to[1] + minLen, to[2]];
  }
  const outLen = Math.max(len * scaleLen, minLen);
  const inv = outLen / len;
  return [to[0] + dx * inv, to[1] + dy * inv, to[2] + dz * inv];
}

function pointToSegmentDistance(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const lenSq = abx * abx + aby * aby + abz * abz;
  if (lenSq < 1e-10) {
    const dx = px - ax;
    const dy = py - ay;
    const dz = pz - az;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  let t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + abx * t - px;
  const cy = ay + aby * t - py;
  const cz = az + abz * t - pz;
  return Math.sqrt(cx * cx + cy * cy + cz * cz);
}

const SMOOTH_SLOTS = 6;
const FINAL_SLOTS = 4;
const LAPLACIAN_ITERATIONS = 14;
const LAPLACIAN_LAMBDA = 0.5;

function computeSmoothedSkinWeights(
  weldGraph: WeldGraph,
  headPos: Record<HumanBone, Vec3>,
  tailPos: Record<HumanBone, Vec3>,
  markers: AutoRigMarkers,
): { weldedIndices: Uint16Array; weldedWeights: Float32Array } {
  const boneCount = AUTO_RIG_BONES.length;
  const V = weldGraph.weldedCount;

  const weldedIndices = new Uint16Array(V * FINAL_SLOTS);
  const weldedWeights = new Float32Array(V * FINAL_SLOTS);

  if (V === 0) {
    return { weldedIndices, weldedWeights };
  }

  // Precompute flat capsule arrays
  const segA = new Float32Array(boneCount * 3);
  const segB = new Float32Array(boneCount * 3);
  const isLeftLeg = new Uint8Array(boneCount);
  const isRightLeg = new Uint8Array(boneCount);
  const isLeftArm = new Uint8Array(boneCount);
  const isRightArm = new Uint8Array(boneCount);
  const isTorso = new Uint8Array(boneCount);

  for (let b = 0; b < boneCount; b++) {
    const bone = AUTO_RIG_BONES[b]!;
    const a = headPos[bone];
    const t = tailPos[bone];
    segA[b * 3] = a[0];
    segA[b * 3 + 1] = a[1];
    segA[b * 3 + 2] = a[2];
    segB[b * 3] = t[0];
    segB[b * 3 + 1] = t[1];
    segB[b * 3 + 2] = t[2];

    if (bone === 'leftUpperLeg' || bone === 'leftLowerLeg' || bone === 'leftFoot' || bone === 'leftToes') {
      isLeftLeg[b] = 1;
    } else if (bone === 'rightUpperLeg' || bone === 'rightLowerLeg' || bone === 'rightFoot' || bone === 'rightToes') {
      isRightLeg[b] = 1;
    } else if (bone === 'leftUpperArm' || bone === 'leftLowerArm' || bone === 'leftHand') {
      isLeftArm[b] = 1;
    } else if (bone === 'rightUpperArm' || bone === 'rightLowerArm' || bone === 'rightHand') {
      isRightArm[b] = 1;
    } else if (bone === 'hips' || bone === 'spine' || bone === 'chest' || bone === 'upperChest') {
      isTorso[b] = 1;
    }
  }

  const groinY = markers.groin[1];
  const leftShoulderX = Math.abs(markers.leftShoulder[0]);
  const rightShoulderX = Math.abs(markers.rightShoulder[0]);
  const leftArmpitY = markers.leftShoulder[1] - 0.06;
  const rightArmpitY = markers.rightShoulder[1] - 0.06;

  let curIdx = new Uint16Array(V * SMOOTH_SLOTS);
  let curWgt = new Float32Array(V * SMOOTH_SLOTS);
  let nxtIdx = new Uint16Array(V * SMOOTH_SLOTS);
  let nxtWgt = new Float32Array(V * SMOOTH_SLOTS);

  const rawW = new Float32Array(boneCount);
  const topB = new Int32Array(SMOOTH_SLOTS);
  const topV = new Float32Array(SMOOTH_SLOTS);

  // 1. Initial anatomically gated inverse-power weights
  for (let v = 0; v < V; v++) {
    const vx = weldGraph.weldedPositions[v * 3]!;
    const vy = weldGraph.weldedPositions[v * 3 + 1]!;
    const vz = weldGraph.weldedPositions[v * 3 + 2]!;

    const inLeftTorsoCore = Math.abs(vx) < leftShoulderX * 0.85 && vy < leftArmpitY;
    const inRightTorsoCore = Math.abs(vx) < rightShoulderX * 0.85 && vy < rightArmpitY;

    for (let b = 0; b < boneCount; b++) {
      const d = pointToSegmentDistance(
        vx,
        vy,
        vz,
        segA[b * 3]!,
        segA[b * 3 + 1]!,
        segA[b * 3 + 2]!,
        segB[b * 3]!,
        segB[b * 3 + 1]!,
        segB[b * 3 + 2]!,
      );

      let gate = 1;
      if (isLeftLeg[b]) {
        if (vx < -0.015) gate *= 6;
        if (vy > groinY + 0.08) gate *= 4;
      } else if (isRightLeg[b]) {
        if (vx > 0.015) gate *= 6;
        if (vy > groinY + 0.08) gate *= 4;
      } else if (isLeftArm[b]) {
        if (vx < 0 || inLeftTorsoCore) gate *= 6;
      } else if (isRightArm[b]) {
        if (vx > 0 || inRightTorsoCore) gate *= 6;
      } else if (isTorso[b]) {
        if (vy < groinY - 0.08) gate *= 4;
      }

      const dEff = d * gate + 0.025;
      const d2 = dEff * dEff;
      rawW[b] = 1 / (d2 * d2);
    }

    // Select top SMOOTH_SLOTS
    topB.fill(0);
    topV.fill(-1);
    for (let b = 0; b < boneCount; b++) {
      const w = rawW[b]!;
      if (w <= topV[SMOOTH_SLOTS - 1]!) continue;
      let pos = SMOOTH_SLOTS - 1;
      while (pos > 0 && w > topV[pos - 1]!) {
        topV[pos] = topV[pos - 1]!;
        topB[pos] = topB[pos - 1]!;
        pos--;
      }
      topV[pos] = w;
      topB[pos] = b;
    }

    let sum = 0;
    for (let k = 0; k < SMOOTH_SLOTS; k++) {
      if (topV[k]! > 0) sum += topV[k]!;
    }
    const base = v * SMOOTH_SLOTS;
    if (sum > 0) {
      const inv = 1 / sum;
      for (let k = 0; k < SMOOTH_SLOTS; k++) {
        curIdx[base + k] = topB[k]!;
        curWgt[base + k] = topV[k]! > 0 ? topV[k]! * inv : 0;
      }
    } else {
      curIdx[base] = 0;
      curWgt[base] = 1;
    }
  }

  // 2. 10 iterations of Laplacian smoothing over weldGraph.neighbors
  const accum = new Float32Array(boneCount);
  for (let iter = 0; iter < LAPLACIAN_ITERATIONS; iter++) {
    for (let v = 0; v < V; v++) {
      const nbrs = weldGraph.neighbors[v]!;
      const base = v * SMOOTH_SLOTS;
      if (nbrs.length === 0) {
        for (let k = 0; k < SMOOTH_SLOTS; k++) {
          nxtIdx[base + k] = curIdx[base + k]!;
          nxtWgt[base + k] = curWgt[base + k]!;
        }
        continue;
      }

      accum.fill(0);
      const selfFactor = 1 - LAPLACIAN_LAMBDA;
      for (let k = 0; k < SMOOTH_SLOTS; k++) {
        const w = curWgt[base + k]!;
        if (w > 0) accum[curIdx[base + k]!]! += selfFactor * w;
      }

      const nbrFactor = LAPLACIAN_LAMBDA / nbrs.length;
      for (let i = 0; i < nbrs.length; i++) {
        const nBase = nbrs[i]! * SMOOTH_SLOTS;
        for (let k = 0; k < SMOOTH_SLOTS; k++) {
          const w = curWgt[nBase + k]!;
          if (w > 0) accum[curIdx[nBase + k]!]! += nbrFactor * w;
        }
      }

      topB.fill(0);
      topV.fill(-1);
      for (let b = 0; b < boneCount; b++) {
        const w = accum[b]!;
        if (w <= topV[SMOOTH_SLOTS - 1]!) continue;
        let pos = SMOOTH_SLOTS - 1;
        while (pos > 0 && w > topV[pos - 1]!) {
          topV[pos] = topV[pos - 1]!;
          topB[pos] = topB[pos - 1]!;
          pos--;
        }
        topV[pos] = w;
        topB[pos] = b;
      }

      let sum = 0;
      for (let k = 0; k < SMOOTH_SLOTS; k++) {
        if (topV[k]! > 0) sum += topV[k]!;
      }
      if (sum > 0) {
        const inv = 1 / sum;
        for (let k = 0; k < SMOOTH_SLOTS; k++) {
          nxtIdx[base + k] = topB[k]!;
          nxtWgt[base + k] = topV[k]! > 0 ? topV[k]! * inv : 0;
        }
      } else {
        nxtIdx[base] = curIdx[base]!;
        nxtWgt[base] = 1;
      }
    }

    const tmpIdx = curIdx;
    curIdx = nxtIdx;
    nxtIdx = tmpIdx;

    const tmpWgt = curWgt;
    curWgt = nxtWgt;
    nxtWgt = tmpWgt;
  }

  // 3. Prune to top 4 influences, drop < 1e-4, and re-normalize to exact 1.0
  for (let v = 0; v < V; v++) {
    const sBase = v * SMOOTH_SLOTS;
    const fBase = v * FINAL_SLOTS;

    let sum = 0;
    for (let k = 0; k < FINAL_SLOTS; k++) {
      const w = curWgt[sBase + k]!;
      if (w >= 1e-4) {
        weldedIndices[fBase + k] = curIdx[sBase + k]!;
        weldedWeights[fBase + k] = w;
        sum += w;
      } else {
        weldedIndices[fBase + k] = 0;
        weldedWeights[fBase + k] = 0;
      }
    }

    if (sum > 0) {
      const inv = 1 / sum;
      for (let k = 0; k < FINAL_SLOTS; k++) {
        weldedWeights[fBase + k] = weldedWeights[fBase + k]! * inv;
      }
    } else {
      weldedIndices[fBase] = curIdx[sBase]!;
      weldedWeights[fBase] = 1;
    }
  }

  return { weldedIndices, weldedWeights };
}

function computeChainSkinWeights(
  weldGraph: WeldGraph,
  headPositions: Vec3[],
  tailPositions: Vec3[],
): { weldedIndices: Uint16Array; weldedWeights: Float32Array } {
  const boneCount = headPositions.length;
  const V = weldGraph.weldedCount;
  const weldedIndices = new Uint16Array(V * FINAL_SLOTS);
  const weldedWeights = new Float32Array(V * FINAL_SLOTS);
  if (V === 0 || boneCount === 0) return { weldedIndices, weldedWeights };

  let curIdx = new Uint16Array(V * SMOOTH_SLOTS);
  let curWgt = new Float32Array(V * SMOOTH_SLOTS);
  let nxtIdx = new Uint16Array(V * SMOOTH_SLOTS);
  let nxtWgt = new Float32Array(V * SMOOTH_SLOTS);
  const rawW = new Float32Array(boneCount);
  const topB = new Int32Array(SMOOTH_SLOTS);
  const topV = new Float32Array(SMOOTH_SLOTS);

  for (let v = 0; v < V; v++) {
    const vx = weldGraph.weldedPositions[v * 3]!;
    const vy = weldGraph.weldedPositions[v * 3 + 1]!;
    const vz = weldGraph.weldedPositions[v * 3 + 2]!;
    for (let b = 0; b < boneCount; b++) {
      const a = headPositions[b]!;
      const t = tailPositions[b]!;
      const d = pointToSegmentDistance(vx, vy, vz, a[0], a[1], a[2], t[0], t[1], t[2]);
      const dEff = d + 0.025;
      const d2 = dEff * dEff;
      rawW[b] = 1 / (d2 * d2);
    }

    topB.fill(0);
    topV.fill(-1);
    for (let b = 0; b < boneCount; b++) {
      const w = rawW[b]!;
      if (w <= topV[SMOOTH_SLOTS - 1]!) continue;
      let pos = SMOOTH_SLOTS - 1;
      while (pos > 0 && w > topV[pos - 1]!) {
        topV[pos] = topV[pos - 1]!;
        topB[pos] = topB[pos - 1]!;
        pos--;
      }
      topV[pos] = w;
      topB[pos] = b;
    }

    let sum = 0;
    for (let k = 0; k < SMOOTH_SLOTS; k++) {
      if (topV[k]! > 0) sum += topV[k]!;
    }
    const base = v * SMOOTH_SLOTS;
    if (sum > 0) {
      const inv = 1 / sum;
      for (let k = 0; k < SMOOTH_SLOTS; k++) {
        curIdx[base + k] = topB[k]!;
        curWgt[base + k] = topV[k]! > 0 ? topV[k]! * inv : 0;
      }
    } else {
      curIdx[base] = 0;
      curWgt[base] = 1;
    }
  }

  const accum = new Float32Array(boneCount);
  for (let iter = 0; iter < LAPLACIAN_ITERATIONS; iter++) {
    for (let v = 0; v < V; v++) {
      const nbrs = weldGraph.neighbors[v]!;
      const base = v * SMOOTH_SLOTS;
      if (nbrs.length === 0) {
        for (let k = 0; k < SMOOTH_SLOTS; k++) {
          nxtIdx[base + k] = curIdx[base + k]!;
          nxtWgt[base + k] = curWgt[base + k]!;
        }
        continue;
      }

      accum.fill(0);
      const selfFactor = 1 - LAPLACIAN_LAMBDA;
      for (let k = 0; k < SMOOTH_SLOTS; k++) {
        const w = curWgt[base + k]!;
        if (w > 0) accum[curIdx[base + k]!]! += selfFactor * w;
      }

      const nbrFactor = LAPLACIAN_LAMBDA / nbrs.length;
      for (let i = 0; i < nbrs.length; i++) {
        const nBase = nbrs[i]! * SMOOTH_SLOTS;
        for (let k = 0; k < SMOOTH_SLOTS; k++) {
          const w = curWgt[nBase + k]!;
          if (w > 0) accum[curIdx[nBase + k]!]! += nbrFactor * w;
        }
      }

      topB.fill(0);
      topV.fill(-1);
      for (let b = 0; b < boneCount; b++) {
        const w = accum[b]!;
        if (w <= topV[SMOOTH_SLOTS - 1]!) continue;
        let pos = SMOOTH_SLOTS - 1;
        while (pos > 0 && w > topV[pos - 1]!) {
          topV[pos] = topV[pos - 1]!;
          topB[pos] = topB[pos - 1]!;
          pos--;
        }
        topV[pos] = w;
        topB[pos] = b;
      }

      let sum = 0;
      for (let k = 0; k < SMOOTH_SLOTS; k++) {
        if (topV[k]! > 0) sum += topV[k]!;
      }
      if (sum > 0) {
        const inv = 1 / sum;
        for (let k = 0; k < SMOOTH_SLOTS; k++) {
          nxtIdx[base + k] = topB[k]!;
          nxtWgt[base + k] = topV[k]! > 0 ? topV[k]! * inv : 0;
        }
      } else {
        nxtIdx[base] = curIdx[base]!;
        nxtWgt[base] = 1;
      }
    }
    const tmpIdx = curIdx; curIdx = nxtIdx; nxtIdx = tmpIdx;
    const tmpWgt = curWgt; curWgt = nxtWgt; nxtWgt = tmpWgt;
  }

  for (let v = 0; v < V; v++) {
    const sBase = v * SMOOTH_SLOTS;
    const fBase = v * FINAL_SLOTS;
    let sum = 0;
    for (let k = 0; k < FINAL_SLOTS; k++) {
      const w = curWgt[sBase + k]!;
      if (Number.isFinite(w) && w >= 1e-4) {
        weldedIndices[fBase + k] = curIdx[sBase + k]!;
        weldedWeights[fBase + k] = w;
        sum += w;
      } else {
        weldedIndices[fBase + k] = 0;
        weldedWeights[fBase + k] = 0;
      }
    }
    if (sum > 0) {
      const inv = 1 / sum;
      for (let k = 0; k < FINAL_SLOTS; k++) {
        weldedWeights[fBase + k] = weldedWeights[fBase + k]! * inv;
      }
    } else {
      weldedIndices[fBase] = curIdx[sBase]!;
      weldedWeights[fBase] = 1;
    }
  }

  return { weldedIndices, weldedWeights };
}

function buildChainAutoRiggedModel(
  geometry: THREE.BufferGeometry,
  materials: THREE.Material[],
  weldGraph: WeldGraph,
  vertexCount: number,
  chainNodes: AutoRigChainNode[],
  precomputedWeights?: { skinIndices: Uint16Array; skinWeights: Float32Array } | null,
): AutoRigBuildResult {
  const nodes = chainNodes.length >= 2 ? chainNodes : [
    { id: 'node_0', label: 'Root', pos: [0, 0, 0] as Vec3 },
    { id: 'node_1', label: 'Tip', pos: [0, 1, 0] as Vec3 },
  ];

  const root = new THREE.Group();
  root.name = 'AutoRigCharacter';

  const bones: Partial<Record<HumanBone, THREE.Bone>> = {};
  const boneArray: THREE.Bone[] = [];
  const boneOrder: HumanBone[] = [];
  const headPositions: Vec3[] = [];
  const tailPositions: Vec3[] = [];

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    const vrmName = i < CHAIN_VRM_BONES.length ? CHAIN_VRM_BONES[i]! : undefined;
    const bone = new THREE.Bone();
    bone.name = vrmName ?? `chain_${i}`;
    if (vrmName) {
      bones[vrmName] = bone;
      boneOrder.push(vrmName);
    }
    boneArray.push(bone);

    if (i === 0) {
      bone.position.set(node.pos[0], node.pos[1], node.pos[2]);
      root.add(bone);
    } else {
      const prev = nodes[i - 1]!;
      bone.position.set(node.pos[0] - prev.pos[0], node.pos[1] - prev.pos[1], node.pos[2] - prev.pos[2]);
      boneArray[i - 1]!.add(bone);
    }

    headPositions.push(node.pos);
    if (i < nodes.length - 1) {
      tailPositions.push(nodes[i + 1]!.pos);
    } else {
      tailPositions.push(projectTip(nodes[i - 1]!.pos, node.pos, 0.35, 0.04));
    }
  }
  root.updateMatrixWorld(true);

  let skinIndices: Uint16Array;
  let skinWeights: Float32Array;
  if (
    precomputedWeights &&
    precomputedWeights.skinIndices.length === vertexCount * FINAL_SLOTS &&
    precomputedWeights.skinWeights.length === vertexCount * FINAL_SLOTS
  ) {
    skinIndices = new Uint16Array(precomputedWeights.skinIndices);
    skinWeights = new Float32Array(precomputedWeights.skinWeights);
  } else {
    const { weldedIndices, weldedWeights } = computeChainSkinWeights(weldGraph, headPositions, tailPositions);
    skinIndices = new Uint16Array(vertexCount * FINAL_SLOTS);
    skinWeights = new Float32Array(vertexCount * FINAL_SLOTS);
    for (let rv = 0; rv < vertexCount; rv++) {
      const wv = weldGraph.renderToWelded[rv]!;
      const srcBase = wv * FINAL_SLOTS;
      const dstBase = rv * FINAL_SLOTS;
      for (let k = 0; k < FINAL_SLOTS; k++) {
        skinIndices[dstBase + k] = weldedIndices[srcBase + k]!;
        skinWeights[dstBase + k] = weldedWeights[srcBase + k]!;
      }
    }
  }

  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, FINAL_SLOTS));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, FINAL_SLOTS));

  const skinnedMesh = new THREE.SkinnedMesh(
    geometry,
    materials.length === 1 ? materials[0]! : materials,
  );
  skinnedMesh.name = 'AutoRigSkinnedMesh';
  skinnedMesh.frustumCulled = false;
  skinnedMesh.castShadow = true;
  skinnedMesh.receiveShadow = true;
  root.add(skinnedMesh);

  const skeleton = new THREE.Skeleton(boneArray);
  skinnedMesh.bind(skeleton);

  return {
    root,
    skinnedMesh,
    skeleton,
    bones,
    boneOrder,
    weldGraph,
    skinIndices,
    skinWeights,
  };
}

/**
 * Builds a VRM 1.0 humanoid (or linear chain/snake) `THREE.SkinnedMesh` + `THREE.Skeleton`
 * from `sourceRoot` and `markers`, computing Laplacian-smoothed skin weights
 * (or applying `precomputedWeights` when provided).
 */
export function buildAutoRiggedModel(
  sourceRoot: THREE.Object3D,
  markers: AutoRigMarkers,
  precomputedWeights?: { skinIndices: Uint16Array; skinWeights: Float32Array } | null,
): AutoRigBuildResult {
  const { geometry, materials } = mergeMeshesForAutoRig(sourceRoot);
  geometry.computeBoundingBox();
  const bbox = geometry.boundingBox;
  const maxY = bbox ? bbox.max.y : 1.7;

  const posAttr = geometry.getAttribute('position');
  const vertexCount = posAttr ? posAttr.count : 0;
  const weldGraph = buildWeldGraph(geometry);

  const config = getAutoRigConfig(markers);
  if (config.preset === 'chain') {
    const chainNodes =
      config.chainNodes && config.chainNodes.length >= 2
        ? config.chainNodes
        : estimateChainAutoRigMarkers(sourceRoot, 6);
    return buildChainAutoRiggedModel(
      geometry,
      materials,
      weldGraph,
      vertexCount,
      chainNodes,
      precomputedWeights,
    );
  }

  const groin = markers.groin;
  const neck = markers.neck;
  const chin = markers.chin;
  const torsoH = Math.max(neck[1] - groin[1], 0.1);

  const hipsPos: Vec3 = [groin[0], groin[1] + 0.04 * torsoH, groin[2]];
  const spinePos = lerpVec3(hipsPos, neck, 0.25);
  const chestPos = lerpVec3(hipsPos, neck, 0.58);
  const upperChestPos = lerpVec3(hipsPos, neck, 0.82);
  const neckPos: Vec3 = [neck[0], neck[1], neck[2]];
  const headPosJoint: Vec3 = [chin[0], chin[1] + 0.05, chin[2]];
  const headTip: Vec3 = [chin[0], Math.max(maxY, chin[1] + 0.15), chin[2]];

  const leftShoulderPos = lerpVec3(upperChestPos, markers.leftShoulder, 0.35);
  const rightShoulderPos = lerpVec3(upperChestPos, markers.rightShoulder, 0.35);
  const leftHandTip = projectTip(markers.leftElbow, markers.leftWrist, 0.45, 0.05);
  const rightHandTip = projectTip(markers.rightElbow, markers.rightWrist, 0.45, 0.05);

  const leftUpperLegPos: Vec3 = [markers.leftKnee[0] * 0.85, groin[1] + 0.02, groin[2]];
  const rightUpperLegPos: Vec3 = [markers.rightKnee[0] * 0.85, groin[1] + 0.02, groin[2]];
  const leftFootLen = Math.max((markers.leftKnee[1] - markers.leftAnkle[1]) * 0.35, 0.08);
  const rightFootLen = Math.max((markers.rightKnee[1] - markers.rightAnkle[1]) * 0.35, 0.08);

  const leftToesPos: Vec3 = [
    markers.leftAnkle[0],
    Math.max(0.01, markers.leftAnkle[1] * 0.25),
    markers.leftAnkle[2] + leftFootLen,
  ];
  const rightToesPos: Vec3 = [
    markers.rightAnkle[0],
    Math.max(0.01, markers.rightAnkle[1] * 0.25),
    markers.rightAnkle[2] + rightFootLen,
  ];

  const leftToesTip: Vec3 = [leftToesPos[0], leftToesPos[1], leftToesPos[2] + leftFootLen * 0.5];
  const rightToesTip: Vec3 = [rightToesPos[0], rightToesPos[1], rightToesPos[2] + rightFootLen * 0.5];

  const headPos: Record<HumanBone, Vec3> = {
    hips: hipsPos,
    spine: spinePos,
    chest: chestPos,
    upperChest: upperChestPos,
    neck: neckPos,
    head: headPosJoint,
    leftShoulder: leftShoulderPos,
    leftUpperArm: markers.leftShoulder,
    leftLowerArm: markers.leftElbow,
    leftHand: markers.leftWrist,
    rightShoulder: rightShoulderPos,
    rightUpperArm: markers.rightShoulder,
    rightLowerArm: markers.rightElbow,
    rightHand: markers.rightWrist,
    leftUpperLeg: leftUpperLegPos,
    leftLowerLeg: markers.leftKnee,
    leftFoot: markers.leftAnkle,
    leftToes: leftToesPos,
    rightUpperLeg: rightUpperLegPos,
    rightLowerLeg: markers.rightKnee,
    rightFoot: markers.rightAnkle,
    rightToes: rightToesPos,
  } as Record<HumanBone, Vec3>;

  const tailPos: Record<HumanBone, Vec3> = {
    hips: spinePos,
    spine: chestPos,
    chest: upperChestPos,
    upperChest: neckPos,
    neck: headPosJoint,
    head: headTip,
    leftShoulder: markers.leftShoulder,
    leftUpperArm: markers.leftElbow,
    leftLowerArm: markers.leftWrist,
    leftHand: leftHandTip,
    rightShoulder: markers.rightShoulder,
    rightUpperArm: markers.rightElbow,
    rightLowerArm: markers.rightWrist,
    rightHand: rightHandTip,
    leftUpperLeg: markers.leftKnee,
    leftLowerLeg: markers.leftAnkle,
    leftFoot: leftToesPos,
    leftToes: leftToesTip,
    rightUpperLeg: markers.rightKnee,
    rightLowerLeg: markers.rightAnkle,
    rightFoot: rightToesPos,
    rightToes: rightToesTip,
  } as Record<HumanBone, Vec3>;

  // Build THREE.Bone hierarchy
  const root = new THREE.Group();
  root.name = 'AutoRigCharacter';

  const bones: Partial<Record<HumanBone, THREE.Bone>> = {};
  for (const boneName of AUTO_RIG_BONES) {
    const bone = new THREE.Bone();
    bone.name = boneName;
    bones[boneName] = bone;
  }

  for (const boneName of AUTO_RIG_BONES) {
    const bone = bones[boneName]!;
    const parentName = HUMAN_PARENT[boneName];
    const hp = headPos[boneName];
    if (parentName && bones[parentName]) {
      const parentBone = bones[parentName]!;
      const php = headPos[parentName];
      bone.position.set(hp[0] - php[0], hp[1] - php[1], hp[2] - php[2]);
      parentBone.add(bone);
    } else {
      bone.position.set(hp[0], hp[1], hp[2]);
      root.add(bone);
    }
  }
  root.updateMatrixWorld(true);

  // Skin weights
  let skinIndices: Uint16Array;
  let skinWeights: Float32Array;

  if (
    precomputedWeights &&
    precomputedWeights.skinIndices.length === vertexCount * FINAL_SLOTS &&
    precomputedWeights.skinWeights.length === vertexCount * FINAL_SLOTS
  ) {
    skinIndices = new Uint16Array(precomputedWeights.skinIndices);
    skinWeights = new Float32Array(precomputedWeights.skinWeights);
  } else {
    const { weldedIndices, weldedWeights } = computeSmoothedSkinWeights(
      weldGraph,
      headPos,
      tailPos,
      markers,
    );
    skinIndices = new Uint16Array(vertexCount * FINAL_SLOTS);
    skinWeights = new Float32Array(vertexCount * FINAL_SLOTS);

    for (let rv = 0; rv < vertexCount; rv++) {
      const wv = weldGraph.renderToWelded[rv]!;
      const srcBase = wv * FINAL_SLOTS;
      const dstBase = rv * FINAL_SLOTS;
      skinIndices[dstBase] = weldedIndices[srcBase]!;
      skinIndices[dstBase + 1] = weldedIndices[srcBase + 1]!;
      skinIndices[dstBase + 2] = weldedIndices[srcBase + 2]!;
      skinIndices[dstBase + 3] = weldedIndices[srcBase + 3]!;
      skinWeights[dstBase] = weldedWeights[srcBase]!;
      skinWeights[dstBase + 1] = weldedWeights[srcBase + 1]!;
      skinWeights[dstBase + 2] = weldedWeights[srcBase + 2]!;
      skinWeights[dstBase + 3] = weldedWeights[srcBase + 3]!;
    }
  }

  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, FINAL_SLOTS));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, FINAL_SLOTS));

  const skinnedMesh = new THREE.SkinnedMesh(
    geometry,
    materials.length === 1 ? materials[0]! : materials,
  );
  skinnedMesh.name = 'AutoRigSkinnedMesh';
  skinnedMesh.frustumCulled = false;
  skinnedMesh.castShadow = true;
  skinnedMesh.receiveShadow = true;
  root.add(skinnedMesh);

  const boneArray = AUTO_RIG_BONES.map((b) => bones[b]!);
  const skeleton = new THREE.Skeleton(boneArray);
  skinnedMesh.bind(skeleton);

  void distVec3;

  return {
    root,
    skinnedMesh,
    skeleton,
    bones,
    boneOrder: [...AUTO_RIG_BONES],
    weldGraph,
    skinIndices,
    skinWeights,
  };
}
