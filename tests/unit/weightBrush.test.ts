import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { HumanBone } from '../../src/rig/humanBones';
import { decodeWeights } from '../../src/rig/weightCodec';
import {
  DEFAULT_BRUSH_MIRROR_X,
  DEFAULT_BRUSH_RADIUS,
  DEFAULT_BRUSH_STRENGTH,
  applyWeightBrushDab,
  buildSurfaceWeldGraph,
  computeEffectiveStrength,
  getBoneWeightAt,
  setBoneWeightAt,
  weightToHeatmapRgb,
} from '../../src/rig/weightBrush';
import {
  getActiveWeightPaintSession,
  setActiveWeightPaintSession,
  subscribeWeightPaintSession,
  WeightPaintSession,
} from '../../src/rig/weightPaintSession';

function sum4(weights: Float32Array, offset: number): number {
  return (
    weights[offset]! +
    weights[offset + 1]! +
    weights[offset + 2]! +
    weights[offset + 3]!
  );
}

function createTestSkinnedMesh(): {
  skinnedMesh: THREE.SkinnedMesh;
  bones: Partial<Record<HumanBone, THREE.Bone>>;
} {
  const hips = new THREE.Bone();
  hips.name = 'hips';
  const spine = new THREE.Bone();
  spine.name = 'spine';
  const leftUpperArm = new THREE.Bone();
  leftUpperArm.name = 'leftUpperArm';
  leftUpperArm.position.set(0.3, 0, 0);
  const rightUpperArm = new THREE.Bone();
  rightUpperArm.name = 'rightUpperArm';
  rightUpperArm.position.set(-0.3, 0, 0);

  hips.add(spine);
  spine.add(leftUpperArm);
  spine.add(rightUpperArm);

  const skeleton = new THREE.Skeleton([hips, spine, leftUpperArm, rightUpperArm]);

  // 4 vertices forming 2 triangles:
  // v0 at (+0.3, 0, 0) - left side
  // v1 at (-0.3, 0, 0) - right side
  // v2 at (0, 0.2, 0)  - center top
  // v3 at (0, -0.2, 0) - center bottom
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(
      new Float32Array([
        0.3, 0, 0,
        -0.3, 0, 0,
        0, 0.2, 0,
        0, -0.2, 0,
      ]),
      3,
    ),
  );
  geometry.setIndex([0, 2, 3, 1, 3, 2]);

  // Initially all vertices 100% weighted to hips (bone 0)
  geometry.setAttribute(
    'skinIndex',
    new THREE.BufferAttribute(
      new Uint16Array([
        0, 0, 0, 0,
        0, 0, 0, 0,
        0, 0, 0, 0,
        0, 0, 0, 0,
      ]),
      4,
    ),
  );
  geometry.setAttribute(
    'skinWeight',
    new THREE.BufferAttribute(
      new Float32Array([
        1, 0, 0, 0,
        1, 0, 0, 0,
        1, 0, 0, 0,
        1, 0, 0, 0,
      ]),
      4,
    ),
  );

  const material = new THREE.MeshStandardMaterial({ color: 0xcccccc });
  const skinnedMesh = new THREE.SkinnedMesh(geometry, material);
  skinnedMesh.add(hips);
  skinnedMesh.bind(skeleton);
  skinnedMesh.updateMatrixWorld(true);

  return {
    skinnedMesh,
    bones: { hips, spine, leftUpperArm, rightUpperArm },
  };
}

describe('computeEffectiveStrength', () => {
  it('scales smoothly with Apple Pencil pressure and uses steady fallback for non-pen', () => {
    const low = computeEffectiveStrength(0.8, 0.1, 'pen');
    const mid = computeEffectiveStrength(0.8, 0.5, 'pen');
    const high = computeEffectiveStrength(0.8, 1.0, 'pen');
    expect(low).toBeGreaterThan(0);
    expect(low).toBeLessThan(mid);
    expect(mid).toBeLessThan(high);
    expect(high).toBeCloseTo(0.8, 5);

    expect(computeEffectiveStrength(0.8, 0, 'mouse')).toBeCloseTo(0.8 * 0.65, 5);
    expect(computeEffectiveStrength(0.8, 0.5, 'touch')).toBeCloseTo(0.8 * 0.65, 5);
  });
});

describe('weightToHeatmapRgb', () => {
  it('returns finite 0..1 RGB values across key ramp stops', () => {
    for (const w of [-0.5, 0, 0.25, 0.5, 0.75, 1, 1.5]) {
      const [r, g, b] = weightToHeatmapRgb(w);
      expect(Number.isFinite(r)).toBe(true);
      expect(Number.isFinite(g)).toBe(true);
      expect(Number.isFinite(b)).toBe(true);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(1);
      expect(g).toBeGreaterThanOrEqual(0);
      expect(g).toBeLessThanOrEqual(1);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThanOrEqual(1);
    }
    expect(weightToHeatmapRgb(0)).toEqual([0.11, 0.17, 0.30]);
    expect(weightToHeatmapRgb(1)).toEqual([0.98, 0.22, 0.18]);
  });
});

describe('setBoneWeightAt', () => {
  it('handles add, subtract with sole-bone redistribution, and top-4 eviction while summing to 1.0', () => {
    const indices = new Uint16Array([2, 0, 0, 0]);
    const weights = new Float32Array([1, 0, 0, 0]);

    // Subtracting sole influence (bone 2) redistributes freed weight onto fallbackParentBone (bone 1)
    setBoneWeightAt(indices, weights, 0, 2, 0.4, 1);
    expect(getBoneWeightAt(indices, weights, 0, 2)).toBeCloseTo(0.4, 4);
    expect(getBoneWeightAt(indices, weights, 0, 1)).toBeCloseTo(0.6, 4);
    expect(sum4(weights, 0)).toBeCloseTo(1.0, 4);

    // Subtracting bone 2 all the way to 0 leaves 1.0 on bone 1 (never 0)
    setBoneWeightAt(indices, weights, 0, 2, 0, 1);
    expect(getBoneWeightAt(indices, weights, 0, 2)).toBeCloseTo(0, 4);
    expect(getBoneWeightAt(indices, weights, 0, 1)).toBeCloseTo(1.0, 4);
    expect(sum4(weights, 0)).toBeCloseTo(1.0, 4);

    // Fill all 4 slots, then evict smallest slot when adding a 5th bone
    const idx4 = new Uint16Array([1, 2, 3, 4]);
    const w4 = new Float32Array([0.5, 0.25, 0.2, 0.05]);
    setBoneWeightAt(idx4, w4, 0, 5, 0.4, 1);
    expect(getBoneWeightAt(idx4, w4, 0, 5)).toBeCloseTo(0.4, 4);
    expect(getBoneWeightAt(idx4, w4, 0, 4)).toBeCloseTo(0, 4);
    expect(sum4(w4, 0)).toBeCloseTo(1.0, 4);
  });
});

describe('applyWeightBrushDab', () => {
  it('supports add, subtract, smooth, and symmetric mirrorX', () => {
    const weldedPositions = new Float32Array([
      0.3, 0, 0,   // 0: +X
      -0.3, 0, 0,  // 1: -X
      0.0, 0, 0,   // 2: center (neighbor of 0 and 1)
      5.0, 0, 0,   // 3: far outside radius
    ]);
    const neighbors = [
      new Int32Array([2]),
      new Int32Array([2]),
      new Int32Array([0, 1]),
      new Int32Array([]),
    ];
    const weldedIndices = new Uint16Array([
      0, 0, 0, 0,
      0, 0, 0, 0,
      0, 0, 0, 0,
      0, 0, 0, 0,
    ]);
    const weldedWeights = new Float32Array([
      1, 0, 0, 0,
      1, 0, 0, 0,
      1, 0, 0, 0,
      1, 0, 0, 0,
    ]);

    const meshData = {
      weldedCount: 4,
      weldedPositions,
      neighbors,
      weldedIndices,
      weldedWeights,
    };

    // Add with mirrorX: +X paints leftUpperArm (bone 2), -X paints rightUpperArm (bone 3)
    const modAdd = applyWeightBrushDab(
      {
        hitLocal: new THREE.Vector3(0.3, 0, 0),
        radius: 0.15,
        strength: 1.0,
        pressure: 1.0,
        pointerType: 'pen',
        mode: 'add',
        boneIndex: 2,
        mirrorBoneIndex: 3,
        fallbackParentBoneIndex: 1,
        mirrorX: true,
      },
      meshData,
    );

    expect(Array.from(modAdd).sort()).toEqual([0, 1]);
    expect(getBoneWeightAt(weldedIndices, weldedWeights, 0, 2)).toBeCloseTo(1.0, 4);
    expect(getBoneWeightAt(weldedIndices, weldedWeights, 4, 3)).toBeCloseTo(1.0, 4);
    expect(getBoneWeightAt(weldedIndices, weldedWeights, 12, 0)).toBeCloseTo(1.0, 4);

    // Subtract on vertex 0 while keeping sum === 1.0
    applyWeightBrushDab(
      {
        hitLocal: new THREE.Vector3(0.3, 0, 0),
        radius: 0.15,
        strength: 0.5,
        pressure: 1.0,
        pointerType: 'pen',
        mode: 'subtract',
        boneIndex: 2,
        mirrorBoneIndex: null,
        fallbackParentBoneIndex: 1,
        mirrorX: false,
      },
      meshData,
    );
    const wAfterSub = getBoneWeightAt(weldedIndices, weldedWeights, 0, 2);
    expect(wAfterSub).toBeCloseTo(0.5, 4);
    expect(sum4(weldedWeights, 0)).toBeCloseTo(1.0, 4);

    // Smooth reduces contrast between vertex 0 (0.5) and neighbor vertex 2 (0.0)
    applyWeightBrushDab(
      {
        hitLocal: new THREE.Vector3(0.3, 0, 0),
        radius: 0.15,
        strength: 0.5,
        pressure: 1.0,
        pointerType: 'pen',
        mode: 'smooth',
        boneIndex: 2,
        mirrorBoneIndex: null,
        fallbackParentBoneIndex: 1,
        mirrorX: false,
      },
      meshData,
    );
    const wAfterSmooth = getBoneWeightAt(weldedIndices, weldedWeights, 0, 2);
    expect(wAfterSmooth).toBeLessThan(wAfterSub);
    expect(wAfterSmooth).toBeGreaterThan(0);
    expect(sum4(weldedWeights, 0)).toBeCloseTo(1.0, 4);
  });
});

describe('buildSurfaceWeldGraph', () => {
  it('welds coincident seam vertices into one welded vertex with shared 1-ring neighbors', () => {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([
          0, 0, 0,
          0, 0, 0, // duplicate seam vertex
          1, 0, 0,
          0, 1, 0,
        ]),
        3,
      ),
    );
    geom.setIndex([0, 2, 3, 1, 2, 3]);
    const graph = buildSurfaceWeldGraph(geom);
    expect(graph.weldedCount).toBe(3);
    expect(graph.renderToWelded[0]).toBe(graph.renderToWelded[1]);
  });
});

describe('WeightPaintSession', () => {
  it('supports stroke undo/redo, encoded weight round-trip, and clean cancel restore', () => {
    const { skinnedMesh, bones } = createTestSkinnedMesh();
    const originalMaterial = skinnedMesh.material;
    const geom = skinnedMesh.geometry;

    const initialIdxCopy = Uint16Array.from(
      (geom.getAttribute('skinIndex') as THREE.BufferAttribute).array as Uint16Array,
    );
    const initialWCopy = Float32Array.from(
      (geom.getAttribute('skinWeight') as THREE.BufferAttribute).array as Float32Array,
    );

    const session = new WeightPaintSession({
      objectId: 'char_1',
      skinnedMesh,
      bones,
      initialBone: 'leftUpperArm',
    });

    setActiveWeightPaintSession(session);
    expect(getActiveWeightPaintSession()).toBe(session);

    let notifications = 0;
    const unsub = subscribeWeightPaintSession(() => {
      notifications += 1;
    });

    expect(skinnedMesh.material).not.toBe(originalMaterial);
    expect((skinnedMesh.material as THREE.Material).userData.weightPaintActive).toBe(true);

    session.setRadius(0.15);
    session.setStrength(1.0);
    session.setMirrorX(true);

    session.beginStroke();
    const hitOk = session.dab(new THREE.Vector3(0.3, 0, 0), 0, 1.0, 'pen');
    expect(hitOk).toBe(true);
    session.endStroke();

    const snapAfterPaint = session.getSnapshot();
    expect(snapAfterPaint.canUndo).toBe(true);
    expect(snapAfterPaint.canRedo).toBe(false);
    expect(snapAfterPaint.dirty).toBe(true);
    expect(notifications).toBeGreaterThan(0);

    // Painted weights differ from initial
    const paintedEncoded = session.exportEncodedWeights();
    const decoded = decodeWeights(paintedEncoded);
    expect(decoded).not.toBeNull();
    expect(decoded!.vertexCount).toBe(4);
    expect(decoded!.boneCount).toBe(4);
    // Vertex 0 (+0.3, 0, 0) should now be weighted to leftUpperArm (skel index 2)
    expect(getBoneWeightAt(decoded!.skinIndices, decoded!.skinWeights, 0, 2)).toBeCloseTo(1.0, 3);
    // Vertex 1 (-0.3, 0, 0) mirrored to rightUpperArm (skel index 3)
    expect(getBoneWeightAt(decoded!.skinIndices, decoded!.skinWeights, 4, 3)).toBeCloseTo(1.0, 3);

    // Undo restores exact original skinIndex/skinWeight bytes
    expect(session.undo()).toBe(true);
    const afterUndo = decodeWeights(session.exportEncodedWeights())!;
    expect(Array.from(afterUndo.skinIndices)).toEqual(Array.from(initialIdxCopy));
    for (let i = 0; i < initialWCopy.length; i += 1) {
      expect(afterUndo.skinWeights[i]).toBeCloseTo(initialWCopy[i]!, 5);
    }
    expect(session.getSnapshot().canUndo).toBe(false);
    expect(session.getSnapshot().canRedo).toBe(true);

    // Redo reapplies exact painted bytes
    expect(session.redo()).toBe(true);
    const afterRedo = decodeWeights(session.exportEncodedWeights())!;
    expect(getBoneWeightAt(afterRedo.skinIndices, afterRedo.skinWeights, 0, 2)).toBeCloseTo(1.0, 3);
    expect(getBoneWeightAt(afterRedo.skinIndices, afterRedo.skinWeights, 4, 3)).toBeCloseTo(1.0, 3);

    // Cancel restores original material and weights cleanly
    session.cancel();
    expect(skinnedMesh.material).toBe(originalMaterial);
    expect(geom.getAttribute('color')).toBeUndefined();
    const skinIdxAttr = geom.getAttribute('skinIndex') as THREE.BufferAttribute;
    const skinWAttr = geom.getAttribute('skinWeight') as THREE.BufferAttribute;
    expect(Array.from(skinIdxAttr.array as Uint16Array)).toEqual(Array.from(initialIdxCopy));
    expect(Array.from(skinWAttr.array as Float32Array)).toEqual(Array.from(initialWCopy));

    unsub();
    setActiveWeightPaintSession(null);
  });

  it('uses smaller precision defaults (radius 0.035, strength 0.25, mirrorX false) and geodesic front-facing flood', () => {
    expect(DEFAULT_BRUSH_RADIUS).toBeCloseTo(0.035, 5);
    expect(DEFAULT_BRUSH_STRENGTH).toBeCloseTo(0.25, 5);
    expect(DEFAULT_BRUSH_MIRROR_X).toBe(false);

    const { skinnedMesh, bones } = createTestSkinnedMesh();
    const session = new WeightPaintSession({
      objectId: 'char_defaults',
      skinnedMesh,
      bones,
    });
    const snap = session.getSnapshot();
    expect(snap.radius).toBeCloseTo(0.035, 5);
    expect(snap.strength).toBeCloseTo(0.25, 5);
    expect(snap.mirrorX).toBe(false);
    session.dispose(true);

    // Geodesic + backface test:
    // v0 at (0, 0, 0) front (+Z normal), connected to v1 at (0.02, 0, 0) front (+Z normal)
    // v2 at (0, 0, 0.01) is physically close (1cm) but DISCONNECTED and back-facing (-Z normal)
    // v3 at (0.02, 0, 0.01) is connected ONLY to v2 (back-facing)
    const weldedPositions = new Float32Array([
      0, 0, 0,
      0.02, 0, 0,
      0, 0, 0.01,
      0.02, 0, 0.01,
    ]);
    const weldedNormals = new Float32Array([
      0, 0, 1,
      0, 0, 1,
      0, 0, -1,
      0, 0, -1,
    ]);
    const neighbors = [
      new Int32Array([1]),
      new Int32Array([0]),
      new Int32Array([3]),
      new Int32Array([2]),
    ];
    const weldedIndices = new Uint16Array(16);
    const weldedWeights = new Float32Array([
      1, 0, 0, 0,
      1, 0, 0, 0,
      1, 0, 0, 0,
      1, 0, 0, 0,
    ]);

    const mod = applyWeightBrushDab(
      {
        hitLocal: new THREE.Vector3(0, 0, 0),
        radius: 0.05,
        strength: 1.0,
        pressure: 1.0,
        pointerType: 'pen',
        mode: 'add',
        boneIndex: 1,
        fallbackParentBoneIndex: 0,
        mirrorX: false,
        hitTriangle: [0, 1, 1],
        hitNormal: new THREE.Vector3(0, 0, 1),
      },
      {
        weldedCount: 4,
        weldedPositions,
        weldedNormals,
        neighbors,
        weldedIndices,
        weldedWeights,
      },
    );

    expect(Array.from(mod).sort()).toEqual([0, 1]);
    expect(getBoneWeightAt(weldedIndices, weldedWeights, 0, 1)).toBeGreaterThan(0.5);
    expect(getBoneWeightAt(weldedIndices, weldedWeights, 4, 1)).toBeGreaterThan(0.5);
    // Disconnected / back-facing vertices 2 & 3 must remain completely untouched
    expect(getBoneWeightAt(weldedIndices, weldedWeights, 8, 1)).toBe(0);
    expect(getBoneWeightAt(weldedIndices, weldedWeights, 12, 1)).toBe(0);
  });
});
