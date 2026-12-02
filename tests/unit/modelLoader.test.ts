import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { analyzeLoadedModel } from '../../src/import/analyzeImport';
import { loadModelFromBytes } from '../../src/import/modelLoader';
import { disposeObject3D, normalizeImportedModel } from '../../src/import/normalizeModel';
import {
  detectModelFormat,
  HEAVY_FILE_BYTES,
  HEAVY_TRIANGLE_COUNT,
} from '../../src/import/types';
import {
  createSyntheticHumanoidObjText,
  createSyntheticObjText,
  createSyntheticRiggedGlbBytes,
  createSyntheticStaticGlbBytes,
} from '../helpers/syntheticModels';

describe('detectModelFormat', () => {
  it('detects supported extensions case-insensitively and rejects unknown ones', () => {
    expect(detectModelFormat('hero.glb')).toBe('glb');
    expect(detectModelFormat('Hero.VRM')).toBe('vrm');
    expect(detectModelFormat('scene.gltf')).toBe('gltf');
    expect(detectModelFormat('character.FBX')).toBe('fbx');
    expect(detectModelFormat('prop.obj')).toBe('obj');
    expect(detectModelFormat('scene.dae')).toBe('dae');
    expect(detectModelFormat('archive.zip')).toBe('zip');
    expect(detectModelFormat('archive.tar')).toBeNull();
    expect(detectModelFormat('noextension')).toBeNull();
  });
});

describe('loadModelFromBytes & analyzeLoadedModel', () => {
  it('loads and analyzes synthetic OBJ as static', async () => {
    const bytes = new TextEncoder().encode(createSyntheticObjText());
    const loaded = await loadModelFromBytes(bytes, 'obj', 'box.obj');
    expect(loaded.format).toBe('obj');

    const { analysis, boneMap } = analyzeLoadedModel(loaded, {
      filename: 'box.obj',
      fileSizeBytes: bytes.byteLength,
    });
    expect(boneMap.isHumanoid).toBe(false);
    expect(analysis.detection).toBe('static');
    expect(analysis.triangleCount).toBe(12);
    expect(analysis.meshCount).toBeGreaterThanOrEqual(1);
    expect(analysis.heavyWarning).toBe(false);
    disposeObject3D(loaded.root);
  });

  it('loads synthetic humanoid OBJ with ~400-800 triangles', async () => {
    const bytes = new TextEncoder().encode(createSyntheticHumanoidObjText());
    const loaded = await loadModelFromBytes(bytes, 'obj', 'humanoid.obj');
    const { analysis } = analyzeLoadedModel(loaded, {
      filename: 'humanoid.obj',
      fileSizeBytes: bytes.byteLength,
    });
    expect(analysis.detection).toBe('static');
    expect(analysis.triangleCount).toBeGreaterThanOrEqual(300);
    expect(analysis.triangleCount).toBeLessThanOrEqual(900);
    disposeObject3D(loaded.root);
  });

  it('loads and analyzes synthetic static GLB', async () => {
    const bytes = createSyntheticStaticGlbBytes();
    const loaded = await loadModelFromBytes(bytes, 'glb', 'static.glb');
    const { analysis } = analyzeLoadedModel(loaded, {
      filename: 'static.glb',
      fileSizeBytes: bytes.byteLength,
    });
    expect(analysis.detection).toBe('static');
    expect(analysis.triangleCount).toBeGreaterThan(200);
    disposeObject3D(loaded.root);
  });

  it('loads and detects VRM 1.0, VRM 0.x, and Mixamo rigged GLBs', async () => {
    for (const style of ['vrm1', 'vrm0', 'mixamo'] as const) {
      const bytes = createSyntheticRiggedGlbBytes({ style });
      const format = style === 'mixamo' ? 'glb' : 'vrm';
      const loaded = await loadModelFromBytes(bytes, format, `char-${style}.${format}`);
      const { analysis, boneMap } = analyzeLoadedModel(loaded, {
        filename: `char-${style}.${format}`,
        fileSizeBytes: bytes.byteLength,
      });

      expect(boneMap.isHumanoid).toBe(true);
      expect(analysis.detection).toBe('rigged-humanoid');
      expect(analysis.rigSource).toBe(style);
      expect(analysis.mappedBoneCount).toBe(17);
      disposeObject3D(loaded.root);
    }
  });

  it('rejects .gltf files that reference external .bin or texture files', async () => {
    const externalGltf = JSON.stringify({
      asset: { version: '2.0' },
      buffers: [{ uri: 'model.bin', byteLength: 1024 }],
      images: [{ uri: 'albedo.png' }],
    });
    const bytes = new TextEncoder().encode(externalGltf);
    await expect(loadModelFromBytes(bytes, 'gltf', 'external.gltf')).rejects.toThrow(
      /external texture\/bin files/i,
    );
  });

  it('flags heavyWarning when file size or triangle count exceeds thresholds', async () => {
    const bytes = new TextEncoder().encode(createSyntheticObjText());
    const loaded = await loadModelFromBytes(bytes, 'obj', 'heavy.obj');

    const { analysis: heavyBySize } = analyzeLoadedModel(loaded, {
      filename: 'heavy.obj',
      fileSizeBytes: HEAVY_FILE_BYTES + 1024,
      isMobile: true,
    });
    expect(heavyBySize.heavyWarning).toBe(true);
    expect(heavyBySize.warningReasons.some((r) => /Large file/i.test(r))).toBe(true);

    // Inject a high-triangle mesh to trigger triangle threshold
    const bigGeo = new THREE.BufferGeometry();
    const triCount = HEAVY_TRIANGLE_COUNT + 500;
    bigGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(triCount * 9), 3));
    loaded.root.add(new THREE.Mesh(bigGeo, new THREE.MeshBasicMaterial()));

    const { analysis: heavyByTris } = analyzeLoadedModel(loaded, {
      filename: 'heavy.obj',
      fileSizeBytes: 1024,
    });
    expect(heavyByTris.heavyWarning).toBe(true);
    expect(heavyByTris.warningReasons.some((r) => /High detail/i.test(r))).toBe(true);
    disposeObject3D(loaded.root);
  });
});

describe('normalizeImportedModel', () => {
  it('converts cm-scale characters to meters and grounds at y = 0', () => {
    const group = new THREE.Group();
    // 170cm tall box floating at y = 50..220, offset in X/Z
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(50, 170, 30),
      new THREE.MeshBasicMaterial({ color: 0xff0000 }),
    );
    mesh.position.set(40, 135, -20);
    group.add(mesh);

    const res = normalizeImportedModel(group, { asCharacter: true });
    expect(res.unitScale).toBeCloseTo(0.01, 5);
    expect(res.heightMeters).toBeCloseTo(1.7, 3);
    expect((mesh.material as unknown as THREE.MeshStandardMaterial).isMeshStandardMaterial).toBe(true);

    const box = new THREE.Box3().setFromObject(res.wrapper);
    const center = box.getCenter(new THREE.Vector3());
    expect(box.min.y).toBeCloseTo(0, 4);
    expect(center.x).toBeCloseTo(0, 4);
    expect(center.z).toBeCloseTo(0, 4);

    disposeObject3D(res.wrapper);
  });

  it('flips VRM 0.x characters 180 degrees to face +Z', async () => {
    const bytes = createSyntheticRiggedGlbBytes({ style: 'vrm0' });
    const loaded = await loadModelFromBytes(bytes, 'vrm', 'vrm0.vrm');
    const { boneMap } = analyzeLoadedModel(loaded, {
      filename: 'vrm0.vrm',
      fileSizeBytes: bytes.byteLength,
    });

    const res = normalizeImportedModel(loaded.root, {
      asCharacter: true,
      rigSource: boneMap.rigSource,
      mappedBones: boneMap.bones,
    });

    expect(res.facingRotationY).toBeCloseTo(Math.PI, 5);
    disposeObject3D(res.wrapper);
  });
});
