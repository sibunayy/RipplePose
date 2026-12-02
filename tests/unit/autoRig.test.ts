import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { describe, expect, it } from 'vitest';
import {
  AUTO_RIG_BONES,
  AUTO_RIG_MARKER_META,
  AUTO_RIG_MIRRORED_STEPS,
  AUTO_RIG_STEPS,
  addAutoRigNode,
  buildAutoRiggedModel,
  estimateChainAutoRigMarkers,
  estimateDefaultAutoRigMarkers,
  getAutoRigConfig,
  mergeMeshesForAutoRig,
  mirrorMarkerPosition,
  raycastMeshMidpoint,
  removeAutoRigNode,
  resolveMirroredMarkerPlacement,
  withAutoRigConfig,
} from '../../src/rig/autoRig';
import { HUMAN_PARENT } from '../../src/rig/humanBones';
import { createSyntheticHumanoidObjText } from '../helpers/syntheticModels';

function loadSyntheticHumanoid(): THREE.Group {
  const loader = new OBJLoader();
  return loader.parse(createSyntheticHumanoidObjText());
}

describe('autoRig', () => {
  it('exposes the 13 full steps, 8 mirrored steps, and metadata for every marker', () => {
    expect(AUTO_RIG_STEPS).toHaveLength(13);
    expect(AUTO_RIG_MIRRORED_STEPS).toHaveLength(8);
    for (const id of AUTO_RIG_STEPS) {
      const meta = AUTO_RIG_MARKER_META[id];
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.hint.length).toBeGreaterThan(0);
      expect(meta.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(meta.thicknessCap).toBeGreaterThan(0);
    }
    expect(mirrorMarkerPosition([0.2, 1.1, -0.05])).toEqual([-0.2, 1.1, -0.05]);
  });

  it('estimates default markers inside the humanoid bounding box', () => {
    const humanoid = loadSyntheticHumanoid();
    const box = new THREE.Box3().setFromObject(humanoid);
    const markers = estimateDefaultAutoRigMarkers(humanoid);

    for (const id of AUTO_RIG_STEPS) {
      const [x, y, z] = markers[id];
      expect(x).toBeGreaterThanOrEqual(box.min.x);
      expect(x).toBeLessThanOrEqual(box.max.x);
      expect(y).toBeGreaterThanOrEqual(box.min.y);
      expect(y).toBeLessThanOrEqual(box.max.y);
      expect(z).toBeGreaterThanOrEqual(box.min.z);
      expect(z).toBeLessThanOrEqual(box.max.z);
    }

    expect(markers.chin[1]).toBeGreaterThan(markers.neck[1]);
    expect(markers.neck[1]).toBeGreaterThan(markers.groin[1]);
    expect(markers.leftShoulder[0]).toBeGreaterThan(0);
    expect(markers.rightShoulder[0]).toBeLessThan(0);
    expect(markers.leftKnee[1]).toBeGreaterThan(markers.leftAnkle[1]);
  });

  it('builds a 22-bone VRM 1.0 skeleton with valid parent chains and normalized seam-free weights', () => {
    const humanoid = loadSyntheticHumanoid();
    const markers = estimateDefaultAutoRigMarkers(humanoid);

    const t0 = performance.now();
    const result = buildAutoRiggedModel(humanoid, markers);
    const elapsedMs = performance.now() - t0;

    // Performance budget: well under 200 ms
    expect(elapsedMs).toBeLessThan(200);

    // 1. All 22 AUTO_RIG_BONES exist and match HUMAN_PARENT
    expect(result.boneOrder).toHaveLength(22);
    expect(result.skeleton.bones).toHaveLength(22);
    for (const boneName of AUTO_RIG_BONES) {
      const bone = result.bones[boneName];
      expect(bone).toBeInstanceOf(THREE.Bone);
      const expectedParent = HUMAN_PARENT[boneName];
      if (expectedParent) {
        expect(bone!.parent).toBe(result.bones[expectedParent]);
      } else {
        expect(bone!.parent).toBe(result.root);
      }
    }

    // 2. Every vertex's 4 skin weights are finite, >= 0, and sum to 1.0 ± 1e-4
    const posAttr = result.skinnedMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const vertexCount = posAttr.count;
    expect(vertexCount).toBeGreaterThan(0);
    expect(result.skinIndices.length).toBe(vertexCount * 4);
    expect(result.skinWeights.length).toBe(vertexCount * 4);

    for (let v = 0; v < vertexCount; v++) {
      const base = v * 4;
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const w = result.skinWeights[base + k]!;
        expect(Number.isFinite(w)).toBe(true);
        expect(w).toBeGreaterThanOrEqual(0);
        sum += w;
      }
      expect(sum).toBeCloseTo(1.0, 4);
    }

    // 3. UV/normal seam vertices at identical 3D positions have identical skinIndex & skinWeight
    const byPosKey = new Map<string, number>();
    let seamPairCount = 0;
    for (let v = 0; v < vertexCount; v++) {
      const key = `${posAttr.getX(v).toFixed(4)},${posAttr.getY(v).toFixed(4)},${posAttr.getZ(v).toFixed(4)}`;
      const prev = byPosKey.get(key);
      if (prev === undefined) {
        byPosKey.set(key, v);
      } else {
        seamPairCount++;
        for (let k = 0; k < 4; k++) {
          expect(result.skinIndices[v * 4 + k]).toBe(result.skinIndices[prev * 4 + k]);
          expect(result.skinWeights[v * 4 + k]).toBe(result.skinWeights[prev * 4 + k]);
        }
      }
    }
    expect(seamPairCount).toBeGreaterThan(0);

    // 4. Sagittal L/R isolation on legs
    const leftLegBoneIndices = new Set(
      (['leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes'] as const).map((b) =>
        AUTO_RIG_BONES.indexOf(b),
      ),
    );
    const rightLegBoneIndices = new Set(
      (['rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes'] as const).map((b) =>
        AUTO_RIG_BONES.indexOf(b),
      ),
    );

    let leftLegVerts = 0;
    let rightLegVerts = 0;
    for (let v = 0; v < vertexCount; v++) {
      const x = posAttr.getX(v);
      const y = posAttr.getY(v);
      if (y >= markers.groin[1]) continue;

      let leftSum = 0;
      let rightSum = 0;
      for (let k = 0; k < 4; k++) {
        const bi = result.skinIndices[v * 4 + k]!;
        const w = result.skinWeights[v * 4 + k]!;
        if (leftLegBoneIndices.has(bi)) leftSum += w;
        if (rightLegBoneIndices.has(bi)) rightSum += w;
      }

      if (x > 0.05) {
        leftLegVerts++;
        expect(leftSum).toBeGreaterThan(0.5);
        expect(rightSum).toBeLessThanOrEqual(0.1);
      } else if (x < -0.05) {
        rightLegVerts++;
        expect(rightSum).toBeGreaterThan(0.5);
        expect(leftSum).toBeLessThanOrEqual(0.1);
      }
    }
    expect(leftLegVerts).toBeGreaterThan(0);
    expect(rightLegVerts).toBeGreaterThan(0);
  });

  it('supports precomputedWeights without recomputing', () => {
    const humanoid = loadSyntheticHumanoid();
    const markers = estimateDefaultAutoRigMarkers(humanoid);
    const first = buildAutoRiggedModel(humanoid, markers);
    const customWeights = new Float32Array(first.skinWeights.length);
    const customIndices = new Uint16Array(first.skinIndices.length);
    for (let v = 0; v < first.skinIndices.length / 4; v++) {
      customIndices[v * 4] = 2;
      customWeights[v * 4] = 1;
    }

    const second = buildAutoRiggedModel(humanoid, markers, {
      skinIndices: customIndices,
      skinWeights: customWeights,
    });
    expect(second.skinIndices[0]).toBe(2);
    expect(second.skinWeights[0]).toBe(1);
  });

  it('raycastMeshMidpoint returns center midpoint instead of front surface', () => {
    const geom = new THREE.CylinderGeometry(0.15, 0.15, 1.0, 16);
    const mat = new THREE.MeshStandardMaterial({ side: THREE.FrontSide });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(0, 0.5, 0);
    mesh.updateMatrixWorld(true);

    const raycaster = new THREE.Raycaster(
      new THREE.Vector3(0, 0.6, 2),
      new THREE.Vector3(0, 0, -1),
    );
    const hit = raycastMeshMidpoint(raycaster, [mesh], new THREE.Matrix4(), 0.5);

    expect(hit).not.toBeNull();
    expect(hit![0]).toBeCloseTo(0, 3);
    expect(hit![1]).toBeCloseTo(0.6, 3);
    expect(hit![2]).toBeCloseTo(0, 3);
    // Original material side is restored
    expect(mat.side).toBe(THREE.FrontSide);
  });

  it('resolveMirroredMarkerPlacement mirrors X and enforces +X left / -X right', () => {
    const humanoid = loadSyntheticHumanoid();
    const base = estimateDefaultAutoRigMarkers(humanoid);

    // Even if artist clicks screen-left (-X) while placing leftElbow, mirrorX enforces +X for left
    const updated = resolveMirroredMarkerPlacement('leftElbow', [-0.45, 1.32, 0.02], true, base);
    expect(updated.leftElbow).toEqual([0.45, 1.32, 0.02]);
    expect(updated.rightElbow).toEqual([-0.45, 1.32, 0.02]);

    // Placing rightWrist with mirrorX=true also enforces +X left / -X right
    const updated2 = resolveMirroredMarkerPlacement('rightWrist', [0.7, 1.3, 0.05], true, updated);
    expect(updated2.leftWrist).toEqual([0.7, 1.3, 0.05]);
    expect(updated2.rightWrist).toEqual([-0.7, 1.3, 0.05]);

    // With mirrorX=false, only the active marker is updated as-is
    const unmirrored = resolveMirroredMarkerPlacement('leftElbow', [-0.33, 1.25, 0], false, base);
    expect(unmirrored.leftElbow).toEqual([-0.33, 1.25, 0]);
    expect(unmirrored.rightElbow).toEqual(base.rightElbow);
  });

  it('mergeMeshesForAutoRig merges multi-mesh groups with missing UVs cleanly', () => {
    const group = new THREE.Group();
    const g1 = new THREE.BoxGeometry(0.2, 0.2, 0.2);
    g1.deleteAttribute('uv');
    const m1 = new THREE.Mesh(g1, new THREE.MeshStandardMaterial({ color: 0xff0000 }));

    const g2 = new THREE.BoxGeometry(0.2, 0.2, 0.2);
    const m2 = new THREE.Mesh(g2, new THREE.MeshStandardMaterial({ color: 0x00ff00 }));
    m2.position.y = 0.5;

    group.add(m1, m2);
    const merged = mergeMeshesForAutoRig(group);
    expect(merged.materials).toHaveLength(2);
    expect(merged.geometry.groups).toHaveLength(2);
    expect(merged.geometry.getAttribute('uv')).toBeDefined();
  });

  it('builds a chain/snake auto-rig with add/remove node support and normalized weights', () => {
    const snake = new THREE.Group();
    const geom = new THREE.CylinderGeometry(0.08, 0.08, 1.8, 12, 16);
    const mesh = new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ color: 0x55aa55 }));
    mesh.position.y = 0.9;
    snake.add(mesh);

    const baseMarkers = estimateDefaultAutoRigMarkers(snake);
    const chainNodes = estimateChainAutoRigMarkers(snake, 6);
    expect(chainNodes).toHaveLength(6);

    let chainMarkers = withAutoRigConfig(baseMarkers, {
      preset: 'chain',
      chainNodes,
    });
    expect(getAutoRigConfig(chainMarkers).preset).toBe('chain');

    // Add a node -> 7 nodes
    const added = addAutoRigNode(chainMarkers);
    chainMarkers = added.markers;
    expect(getAutoRigConfig(chainMarkers).chainNodes).toHaveLength(7);

    // Remove a node -> 6 nodes
    chainMarkers = removeAutoRigNode(chainMarkers);
    expect(getAutoRigConfig(chainMarkers).chainNodes).toHaveLength(6);

    const result = buildAutoRiggedModel(snake, chainMarkers);
    expect(result.skeleton.bones).toHaveLength(6);
    expect(result.boneOrder).toEqual(['hips', 'spine', 'chest', 'upperChest', 'neck', 'head']);

    const vCount = result.skinnedMesh.geometry.getAttribute('position').count;
    for (let v = 0; v < vCount; v++) {
      const base = v * 4;
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const w = result.skinWeights[base + k]!;
        expect(Number.isFinite(w)).toBe(true);
        expect(w).toBeGreaterThanOrEqual(0);
        sum += w;
      }
      expect(sum).toBeCloseTo(1.0, 4);
    }
  });
});
