import * as THREE from 'three';
import { HUMAN_BONES, HUMAN_PARENT, MIRROR, type HumanBone } from './humanBones';
import { encodeWeights } from './weightCodec';
import {
  DEFAULT_BRUSH_MIRROR_X,
  DEFAULT_BRUSH_RADIUS,
  DEFAULT_BRUSH_STRENGTH,
  applyWeightBrushDab,
  barycentricBindPosition,
  buildSurfaceWeldGraph,
  getBoneWeightAt,
  normalizeVertex4,
  weightToHeatmapRgb,
  type SurfaceWeldGraph,
  type WeightBrushMode,
} from './weightBrush';

const MAX_UNDO_STEPS = 60;

export interface WeightPaintSnapshot {
  objectId: string;
  activeBone: HumanBone;
  availableBones: HumanBone[];
  mode: WeightBrushMode;
  radius: number;
  strength: number;
  mirrorX: boolean;
  fingerPaint: boolean;
  testBendDeg: number;
  canUndo: boolean;
  canRedo: boolean;
  dirty: boolean;
}

interface WeldedVertexDelta {
  beforeIdx: [number, number, number, number];
  beforeW: [number, number, number, number];
  afterIdx: [number, number, number, number];
  afterW: [number, number, number, number];
}

type StrokeDeltaMap = Map<number, WeldedVertexDelta>;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function readTuple4Idx(arr: Uint16Array, offset: number): [number, number, number, number] {
  return [arr[offset]!, arr[offset + 1]!, arr[offset + 2]!, arr[offset + 3]!];
}

function readTuple4W(arr: Float32Array, offset: number): [number, number, number, number] {
  return [arr[offset]!, arr[offset + 1]!, arr[offset + 2]!, arr[offset + 3]!];
}

function writeTuple4Idx(
  arr: Uint16Array,
  offset: number,
  v: readonly [number, number, number, number],
): void {
  arr[offset] = v[0];
  arr[offset + 1] = v[1];
  arr[offset + 2] = v[2];
  arr[offset + 3] = v[3];
}

function writeTuple4W(
  arr: Float32Array,
  offset: number,
  v: readonly [number, number, number, number],
): void {
  arr[offset] = v[0];
  arr[offset + 1] = v[1];
  arr[offset + 2] = v[2];
  arr[offset + 3] = v[3];
}

export class WeightPaintSession {
  readonly objectId: string;
  readonly skinnedMesh: THREE.SkinnedMesh;
  readonly availableBones: HumanBone[];

  private readonly boneToSkelIndex = new Map<HumanBone, number>();
  private readonly fallbackParentIndex = new Map<HumanBone, number>();
  private readonly weldGraph: SurfaceWeldGraph;
  private readonly weldedIndices: Uint16Array;
  private readonly weldedWeights: Float32Array;
  private readonly initialSkinIndices: Uint16Array;
  private readonly initialSkinWeights: Float32Array;
  private readonly initialWeldedIndices: Uint16Array;
  private readonly initialWeldedWeights: Float32Array;

  private readonly originalMaterial: THREE.Material | THREE.Material[];
  private readonly originalColorAttr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null;
  private readonly heatmapMaterial: THREE.MeshStandardMaterial;
  private readonly colorAttr: THREE.BufferAttribute;

  private activeBone: HumanBone;
  private mode: WeightBrushMode = 'add';
  private radius = DEFAULT_BRUSH_RADIUS;
  private strength = DEFAULT_BRUSH_STRENGTH;
  private mirrorX = DEFAULT_BRUSH_MIRROR_X;
  private fingerPaint = false;
  private testBendDeg = 0;
  private dirty = false;
  private disposed = false;

  private pendingStroke: StrokeDeltaMap | null = null;
  private undoStack: StrokeDeltaMap[] = [];
  private redoStack: StrokeDeltaMap[] = [];

  private readonly listeners = new Set<() => void>();
  private snapshotCache: WeightPaintSnapshot | null = null;

  constructor(params: {
    objectId: string;
    skinnedMesh: THREE.SkinnedMesh;
    bones: Partial<Record<HumanBone, THREE.Bone>>;
    initialBone?: HumanBone;
  }) {
    this.objectId = params.objectId;
    this.skinnedMesh = params.skinnedMesh;

    const skelBones = params.skinnedMesh.skeleton?.bones ?? [];
    const boneObjToIndex = new Map<THREE.Bone, number>();
    for (let i = 0; i < skelBones.length; i += 1) {
      boneObjToIndex.set(skelBones[i]!, i);
    }

    const available: HumanBone[] = [];
    for (const hb of HUMAN_BONES) {
      const boneObj = params.bones[hb];
      if (!boneObj) continue;
      const idx = boneObjToIndex.get(boneObj);
      if (idx !== undefined) {
        this.boneToSkelIndex.set(hb, idx);
        available.push(hb);
      }
    }
    this.availableBones = available;

    const hipsFallback = this.boneToSkelIndex.get('hips') ?? 0;
    for (const hb of available) {
      let cur: HumanBone | null = HUMAN_PARENT[hb];
      let parentIdx: number | undefined;
      while (cur) {
        const idx = this.boneToSkelIndex.get(cur);
        if (idx !== undefined) {
          parentIdx = idx;
          break;
        }
        cur = HUMAN_PARENT[cur];
      }
      this.fallbackParentIndex.set(hb, parentIdx ?? hipsFallback);
    }

    if (params.initialBone && this.boneToSkelIndex.has(params.initialBone)) {
      this.activeBone = params.initialBone;
    } else if (this.boneToSkelIndex.has('spine')) {
      this.activeBone = 'spine';
    } else {
      this.activeBone = available[0] ?? 'hips';
    }

    const geometry = params.skinnedMesh.geometry;
    const posAttr = geometry.getAttribute('position');
    const vertexCount = posAttr ? posAttr.count : 0;

    let skinIdxAttr = geometry.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
    let skinWAttr = geometry.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;

    if (!skinIdxAttr) {
      skinIdxAttr = new THREE.BufferAttribute(new Uint16Array(vertexCount * 4), 4);
      geometry.setAttribute('skinIndex', skinIdxAttr);
    }
    if (!skinWAttr) {
      const wArr = new Float32Array(vertexCount * 4);
      for (let v = 0; v < vertexCount; v += 1) {
        wArr[v * 4] = 1;
      }
      skinWAttr = new THREE.BufferAttribute(wArr, 4);
      geometry.setAttribute('skinWeight', skinWAttr);
    }

    this.initialSkinIndices = new Uint16Array(vertexCount * 4);
    this.initialSkinWeights = new Float32Array(vertexCount * 4);
    for (let v = 0; v < vertexCount; v += 1) {
      const base = v * 4;
      this.initialSkinIndices[base] = skinIdxAttr.getX(v);
      this.initialSkinIndices[base + 1] = skinIdxAttr.getY(v);
      this.initialSkinIndices[base + 2] = skinIdxAttr.getZ(v);
      this.initialSkinIndices[base + 3] = skinIdxAttr.getW(v);
      this.initialSkinWeights[base] = skinWAttr.getX(v);
      this.initialSkinWeights[base + 1] = skinWAttr.getY(v);
      this.initialSkinWeights[base + 2] = skinWAttr.getZ(v);
      this.initialSkinWeights[base + 3] = skinWAttr.getW(v);
    }

    this.weldGraph = buildSurfaceWeldGraph(geometry);
    const { weldedCount, weldedToRender } = this.weldGraph;
    this.weldedIndices = new Uint16Array(weldedCount * 4);
    this.weldedWeights = new Float32Array(weldedCount * 4);

    for (let w = 0; w < weldedCount; w += 1) {
      const sampleV = weldedToRender[w]![0]!;
      const sBase = sampleV * 4;
      const wBase = w * 4;
      this.weldedIndices[wBase] = this.initialSkinIndices[sBase]!;
      this.weldedIndices[wBase + 1] = this.initialSkinIndices[sBase + 1]!;
      this.weldedIndices[wBase + 2] = this.initialSkinIndices[sBase + 2]!;
      this.weldedIndices[wBase + 3] = this.initialSkinIndices[sBase + 3]!;
      this.weldedWeights[wBase] = this.initialSkinWeights[sBase]!;
      this.weldedWeights[wBase + 1] = this.initialSkinWeights[sBase + 1]!;
      this.weldedWeights[wBase + 2] = this.initialSkinWeights[sBase + 2]!;
      this.weldedWeights[wBase + 3] = this.initialSkinWeights[sBase + 3]!;
      normalizeVertex4(this.weldedIndices, this.weldedWeights, wBase, hipsFallback);
    }

    this.initialWeldedIndices = new Uint16Array(this.weldedIndices);
    this.initialWeldedWeights = new Float32Array(this.weldedWeights);

    this.originalMaterial = params.skinnedMesh.material;
    this.originalColorAttr = geometry.getAttribute('color') ?? null;

    this.heatmapMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.0,
    });
    this.heatmapMaterial.userData.weightPaintActive = true;
    params.skinnedMesh.material = this.heatmapMaterial;

    const colorArray = new Float32Array(vertexCount * 3);
    this.colorAttr = new THREE.BufferAttribute(colorArray, 3);
    geometry.setAttribute('color', this.colorAttr);

    this.refreshAllColors();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit(): void {
    this.snapshotCache = null;
    for (const fn of this.listeners) {
      fn();
    }
  }

  getSnapshot(): WeightPaintSnapshot {
    if (!this.snapshotCache) {
      this.snapshotCache = {
        objectId: this.objectId,
        activeBone: this.activeBone,
        availableBones: this.availableBones,
        mode: this.mode,
        radius: this.radius,
        strength: this.strength,
        mirrorX: this.mirrorX,
        fingerPaint: this.fingerPaint,
        testBendDeg: this.testBendDeg,
        canUndo: this.undoStack.length > 0,
        canRedo: this.redoStack.length > 0,
        dirty: this.dirty,
      };
    }
    return this.snapshotCache;
  }

  setActiveBone(bone: HumanBone): void {
    if (this.activeBone === bone || !this.boneToSkelIndex.has(bone)) return;
    this.activeBone = bone;
    this.refreshAllColors();
    this.emit();
  }

  setMode(mode: WeightBrushMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.emit();
  }

  setRadius(radius: number): void {
    const next = clamp(radius, 0.01, 1.0);
    if (this.radius === next) return;
    this.radius = next;
    this.emit();
  }

  setStrength(strength: number): void {
    const next = clamp(strength, 0.01, 1.0);
    if (this.strength === next) return;
    this.strength = next;
    this.emit();
  }

  setMirrorX(mirrorX: boolean): void {
    if (this.mirrorX === mirrorX) return;
    this.mirrorX = mirrorX;
    this.emit();
  }

  setFingerPaint(fingerPaint: boolean): void {
    if (this.fingerPaint === fingerPaint) return;
    this.fingerPaint = fingerPaint;
    this.emit();
  }

  setTestBendDeg(deg: number): void {
    const next = clamp(deg, -90, 90);
    if (this.testBendDeg === next) return;
    this.testBendDeg = next;
    this.emit();
  }

  getTestBend(): { bone: HumanBone; angleRad: number } {
    return {
      bone: this.activeBone,
      angleRad: (this.testBendDeg * Math.PI) / 180,
    };
  }

  beginStroke(): void {
    if (this.disposed) return;
    this.pendingStroke = new Map();
  }

  dab(
    hitWorld: THREE.Vector3,
    faceIndex: number | undefined,
    pressure: number,
    pointerType: string,
  ): boolean {
    if (this.disposed) return false;

    const geometry = this.skinnedMesh.geometry;
    const hitLocalRaw = this.skinnedMesh.worldToLocal(hitWorld.clone());
    let hitLocal = hitLocalRaw;

    if (faceIndex != null && this.testBendDeg !== 0) {
      const posAttr = geometry.getAttribute('position');
      if (posAttr) {
        hitLocal = barycentricBindPosition(geometry, faceIndex, hitLocalRaw, (vIdx, out) => {
          out.fromBufferAttribute(posAttr, vIdx);
          this.skinnedMesh.applyBoneTransform(vIdx, out);
        });
      }
    }

    const boneIndex = this.boneToSkelIndex.get(this.activeBone) ?? 0;
    const mirrorBone = MIRROR[this.activeBone];
    const mirrorBoneIndex = this.boneToSkelIndex.get(mirrorBone) ?? null;
    const fallbackParentBoneIndex = this.fallbackParentIndex.get(this.activeBone) ?? 0;
    const mirrorFallbackParentBoneIndex =
      mirrorBoneIndex != null
        ? (this.fallbackParentIndex.get(mirrorBone) ?? fallbackParentBoneIndex)
        : undefined;

    // Snapshot pre-dab weights for vertices within radius when a stroke is open
    let preSnapshot: Map<
      number,
      {
        idx: [number, number, number, number];
        w: [number, number, number, number];
      }
    > | null = null;

    if (this.pendingStroke) {
      preSnapshot = new Map();
      const { weldedCount, weldedPositions } = this.weldGraph;
      const rSq = this.radius * this.radius;
      const checkMirror = this.mirrorX && mirrorBoneIndex != null;
      for (let w = 0; w < weldedCount; w += 1) {
        if (this.pendingStroke.has(w)) continue;
        const pBase = w * 3;
        const px = weldedPositions[pBase]!;
        const py = weldedPositions[pBase + 1]!;
        const pz = weldedPositions[pBase + 2]!;

        const dx = px - hitLocal.x;
        const dy = py - hitLocal.y;
        const dz = pz - hitLocal.z;
        let inside = dx * dx + dy * dy + dz * dz < rSq;

        if (!inside && checkMirror) {
          const mdx = px + hitLocal.x;
          inside = mdx * mdx + dy * dy + dz * dz < rSq;
        }

        if (inside) {
          const offset = w * 4;
          preSnapshot.set(w, {
            idx: readTuple4Idx(this.weldedIndices, offset),
            w: readTuple4W(this.weldedWeights, offset),
          });
        }
      }
    }

    let hitTriangle: [number, number, number] | null = null;
    let hitNormal: THREE.Vector3 | null = null;
    if (faceIndex != null && faceIndex >= 0) {
      const posAttr = geometry.getAttribute('position');
      const indexAttr = geometry.getIndex();
      const base = faceIndex * 3;
      const maxIdx = indexAttr ? indexAttr.count : (posAttr?.count ?? 0);
      if (posAttr && base + 2 < maxIdx) {
        const i0 = indexAttr ? indexAttr.getX(base) : base;
        const i1 = indexAttr ? indexAttr.getX(base + 1) : base + 1;
        const i2 = indexAttr ? indexAttr.getX(base + 2) : base + 2;
        hitTriangle = [
          this.weldGraph.renderToWelded[i0]!,
          this.weldGraph.renderToWelded[i1]!,
          this.weldGraph.renderToWelded[i2]!,
        ];
        const a = new THREE.Vector3().fromBufferAttribute(posAttr, i0);
        const b = new THREE.Vector3().fromBufferAttribute(posAttr, i1);
        const c = new THREE.Vector3().fromBufferAttribute(posAttr, i2);
        const n = b.sub(a).cross(c.sub(a));
        if (n.lengthSq() > 1e-12) {
          hitNormal = n.normalize();
        }
      }
    }

    const modified = applyWeightBrushDab(
      {
        hitLocal,
        radius: this.radius,
        strength: this.strength,
        pressure,
        pointerType,
        mode: this.mode,
        boneIndex,
        mirrorBoneIndex,
        fallbackParentBoneIndex,
        mirrorFallbackParentBoneIndex,
        mirrorX: this.mirrorX,
        hitTriangle,
        hitNormal,
      },
      {
        weldedCount: this.weldGraph.weldedCount,
        weldedPositions: this.weldGraph.weldedPositions,
        weldedNormals: this.weldGraph.weldedNormals,
        neighbors: this.weldGraph.neighbors,
        weldedIndices: this.weldedIndices,
        weldedWeights: this.weldedWeights,
      },
    );

    if (modified.length === 0) return false;

    if (this.pendingStroke && preSnapshot) {
      for (let i = 0; i < modified.length; i += 1) {
        const w = modified[i]!;
        const offset = w * 4;
        const afterIdx = readTuple4Idx(this.weldedIndices, offset);
        const afterW = readTuple4W(this.weldedWeights, offset);
        const existing = this.pendingStroke.get(w);
        if (existing) {
          existing.afterIdx = afterIdx;
          existing.afterW = afterW;
        } else {
          const before = preSnapshot.get(w);
          if (before) {
            this.pendingStroke.set(w, {
              beforeIdx: before.idx,
              beforeW: before.w,
              afterIdx,
              afterW,
            });
          }
        }
      }
    }

    this.syncModifiedWeldedToRender(modified);
    return true;
  }

  endStroke(): void {
    if (this.disposed) return;
    if (this.pendingStroke && this.pendingStroke.size > 0) {
      this.undoStack.push(this.pendingStroke);
      if (this.undoStack.length > MAX_UNDO_STEPS) {
        this.undoStack.shift();
      }
      this.redoStack.length = 0;
      this.dirty = true;
      this.pendingStroke = null;
      this.emit();
    } else {
      this.pendingStroke = null;
    }
  }

  undo(): boolean {
    if (this.disposed || this.undoStack.length === 0) return false;
    const stroke = this.undoStack.pop()!;
    const modified: number[] = [];
    for (const [w, delta] of stroke) {
      const offset = w * 4;
      writeTuple4Idx(this.weldedIndices, offset, delta.beforeIdx);
      writeTuple4W(this.weldedWeights, offset, delta.beforeW);
      modified.push(w);
    }
    this.redoStack.push(stroke);
    this.dirty = this.undoStack.length > 0;
    this.syncModifiedWeldedToRender(modified);
    this.emit();
    return true;
  }

  redo(): boolean {
    if (this.disposed || this.redoStack.length === 0) return false;
    const stroke = this.redoStack.pop()!;
    const modified: number[] = [];
    for (const [w, delta] of stroke) {
      const offset = w * 4;
      writeTuple4Idx(this.weldedIndices, offset, delta.afterIdx);
      writeTuple4W(this.weldedWeights, offset, delta.afterW);
      modified.push(w);
    }
    this.undoStack.push(stroke);
    this.dirty = true;
    this.syncModifiedWeldedToRender(modified);
    this.emit();
    return true;
  }

  exportEncodedWeights(): Uint8Array {
    const geometry = this.skinnedMesh.geometry;
    const posAttr = geometry.getAttribute('position');
    const vertexCount = posAttr ? posAttr.count : 0;
    const { renderToWelded } = this.weldGraph;

    const skinIndices = new Uint16Array(vertexCount * 4);
    const skinWeights = new Float32Array(vertexCount * 4);

    for (let v = 0; v < vertexCount; v += 1) {
      const w = renderToWelded[v]!;
      const wBase = w * 4;
      const base = v * 4;
      skinIndices[base] = this.weldedIndices[wBase]!;
      skinIndices[base + 1] = this.weldedIndices[wBase + 1]!;
      skinIndices[base + 2] = this.weldedIndices[wBase + 2]!;
      skinIndices[base + 3] = this.weldedIndices[wBase + 3]!;
      skinWeights[base] = this.weldedWeights[wBase]!;
      skinWeights[base + 1] = this.weldedWeights[wBase + 1]!;
      skinWeights[base + 2] = this.weldedWeights[wBase + 2]!;
      skinWeights[base + 3] = this.weldedWeights[wBase + 3]!;
    }

    return encodeWeights({
      vertexCount,
      boneCount: this.skinnedMesh.skeleton?.bones.length ?? 0,
      skinIndices,
      skinWeights,
    });
  }

  cancel(): void {
    if (this.disposed) return;
    const geometry = this.skinnedMesh.geometry;
    const skinIdxAttr = geometry.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
    const skinWAttr = geometry.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
    const vertexCount = Math.floor(this.initialSkinIndices.length / 4);

    if (skinIdxAttr && skinWAttr) {
      for (let v = 0; v < vertexCount; v += 1) {
        const base = v * 4;
        skinIdxAttr.setXYZW(
          v,
          this.initialSkinIndices[base]!,
          this.initialSkinIndices[base + 1]!,
          this.initialSkinIndices[base + 2]!,
          this.initialSkinIndices[base + 3]!,
        );
        skinWAttr.setXYZW(
          v,
          this.initialSkinWeights[base]!,
          this.initialSkinWeights[base + 1]!,
          this.initialSkinWeights[base + 2]!,
          this.initialSkinWeights[base + 3]!,
        );
      }
      skinIdxAttr.needsUpdate = true;
      skinWAttr.needsUpdate = true;
    }

    this.weldedIndices.set(this.initialWeldedIndices);
    this.weldedWeights.set(this.initialWeldedWeights);
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.pendingStroke = null;
    this.dirty = false;
    this.testBendDeg = 0;

    this.dispose(true);
  }

  dispose(restoreMaterials = true): void {
    if (this.disposed) return;
    this.disposed = true;

    if (restoreMaterials) {
      this.skinnedMesh.material = this.originalMaterial;
      const geometry = this.skinnedMesh.geometry;
      if (this.originalColorAttr) {
        geometry.setAttribute('color', this.originalColorAttr);
      } else {
        geometry.deleteAttribute('color');
      }
    }

    delete this.heatmapMaterial.userData.weightPaintActive;
    this.heatmapMaterial.dispose();
    this.listeners.clear();
  }

  private syncModifiedWeldedToRender(modifiedWelded: ArrayLike<number>): void {
    const geometry = this.skinnedMesh.geometry;
    const skinIdxAttr = geometry.getAttribute('skinIndex') as THREE.BufferAttribute;
    const skinWAttr = geometry.getAttribute('skinWeight') as THREE.BufferAttribute;
    const activeBoneIdx = this.boneToSkelIndex.get(this.activeBone) ?? 0;

    for (let i = 0; i < modifiedWelded.length; i += 1) {
      const w = modifiedWelded[i]!;
      const wBase = w * 4;
      const i0 = this.weldedIndices[wBase]!;
      const i1 = this.weldedIndices[wBase + 1]!;
      const i2 = this.weldedIndices[wBase + 2]!;
      const i3 = this.weldedIndices[wBase + 3]!;
      const w0 = this.weldedWeights[wBase]!;
      const w1 = this.weldedWeights[wBase + 1]!;
      const w2 = this.weldedWeights[wBase + 2]!;
      const w3 = this.weldedWeights[wBase + 3]!;

      const activeW = getBoneWeightAt(this.weldedIndices, this.weldedWeights, wBase, activeBoneIdx);
      const [r, g, b] = weightToHeatmapRgb(activeW);

      const renderVerts = this.weldGraph.weldedToRender[w]!;
      for (let j = 0; j < renderVerts.length; j += 1) {
        const rv = renderVerts[j]!;
        skinIdxAttr.setXYZW(rv, i0, i1, i2, i3);
        skinWAttr.setXYZW(rv, w0, w1, w2, w3);
        this.colorAttr.setXYZ(rv, r, g, b);
      }
    }

    skinIdxAttr.needsUpdate = true;
    skinWAttr.needsUpdate = true;
    this.colorAttr.needsUpdate = true;
  }

  private refreshAllColors(): void {
    const activeBoneIdx = this.boneToSkelIndex.get(this.activeBone) ?? 0;
    const { weldedCount, weldedToRender } = this.weldGraph;

    for (let w = 0; w < weldedCount; w += 1) {
      const activeW = getBoneWeightAt(this.weldedIndices, this.weldedWeights, w * 4, activeBoneIdx);
      const [r, g, b] = weightToHeatmapRgb(activeW);
      const renderVerts = weldedToRender[w]!;
      for (let j = 0; j < renderVerts.length; j += 1) {
        this.colorAttr.setXYZ(renderVerts[j]!, r, g, b);
      }
    }

    this.colorAttr.needsUpdate = true;
  }
}

let activeSession: WeightPaintSession | null = null;
let activeSessionUnsub: (() => void) | null = null;
const registryListeners = new Set<() => void>();

function notifyRegistry(): void {
  for (const fn of registryListeners) {
    fn();
  }
}

export function setActiveWeightPaintSession(session: WeightPaintSession | null): void {
  if (activeSession === session) return;
  if (activeSessionUnsub) {
    activeSessionUnsub();
    activeSessionUnsub = null;
  }
  activeSession = session;
  if (session) {
    activeSessionUnsub = session.subscribe(notifyRegistry);
  }
  notifyRegistry();
}

export function getActiveWeightPaintSession(): WeightPaintSession | null {
  return activeSession;
}

export function subscribeWeightPaintSession(fn: () => void): () => void {
  registryListeners.add(fn);
  return () => {
    registryListeners.delete(fn);
  };
}
