import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createDefaultLook } from '../../src/doc/defaults';
import {
  LookMaterialCache,
  getObjectExportRole,
  getObjectSceneId,
  withLookOverrides,
} from '../../src/viewport/lookMaterials';
import { FinishShader } from '../../src/viewport/lookShaders';

describe('getObjectSceneId & getObjectExportRole', () => {
  it('walks up the parent chain and returns null when absent', () => {
    const root = new THREE.Group();
    root.userData.sceneObjectId = 'char-1';
    root.userData.exportRole = 'shadowCatcher';
    const child = new THREE.Mesh();
    root.add(child);

    const orphan = new THREE.Mesh();

    expect(getObjectSceneId(child)).toBe('char-1');
    expect(getObjectSceneId(root)).toBe('char-1');
    expect(getObjectSceneId(orphan)).toBeNull();

    expect(getObjectExportRole(child)).toBe('shadowCatcher');
    expect(getObjectExportRole(root)).toBe('shadowCatcher');
    expect(getObjectExportRole(orphan)).toBeNull();
  });
});

describe('LookMaterialCache export materials', () => {
  it('disposes holdout, lighting, shadowOnly, and colourId pooled materials', () => {
    const cache = new LookMaterialCache();
    const holdout = cache.getHoldoutMaterial();
    const lighting = cache.getLightingMaterial();
    const shadowOnly = cache.getShadowOnlyMaterial();
    const colourId = cache.getColourIdMaterial('#ff0088');

    const holdoutDispose = vi.spyOn(holdout, 'dispose');
    const lightingDispose = vi.spyOn(lighting, 'dispose');
    const shadowDispose = vi.spyOn(shadowOnly, 'dispose');
    const colourDispose = vi.spyOn(colourId, 'dispose');

    cache.dispose();

    expect(holdoutDispose).toHaveBeenCalledTimes(1);
    expect(lightingDispose).toHaveBeenCalledTimes(1);
    expect(shadowDispose).toHaveBeenCalledTimes(1);
    expect(colourDispose).toHaveBeenCalledTimes(1);
  });
});

describe('withLookOverrides export & isolation modes', () => {
  function buildExportTestScene() {
    const scene = new THREE.Scene();

    const matA = new THREE.MeshStandardMaterial({ color: 0xaa3322 });
    const subjA = new THREE.Mesh(new THREE.BoxGeometry(), matA);
    subjA.userData = { sceneObjectId: 'obj-a', lookRole: 'subject' };
    subjA.renderOrder = 2;

    const matB = new THREE.MeshStandardMaterial({ color: 0x2266aa });
    const subjB = new THREE.Mesh(new THREE.SphereGeometry(), matB);
    subjB.userData = { sceneObjectId: 'obj-b', lookRole: 'subject' };
    subjB.renderOrder = 5;

    const backdropMat = new THREE.MeshStandardMaterial({ color: 0x777777 });
    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(), backdropMat);
    backdrop.userData = { lookRole: 'backdrop' };

    const shadowMat = new THREE.ShadowMaterial({ opacity: 0.28 });
    const shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(), shadowMat);
    shadowCatcher.userData = { lookRole: 'helper', exportRole: 'shadowCatcher' };

    const gridMat = new THREE.MeshBasicMaterial({ color: 0x333333 });
    const plainHelper = new THREE.Mesh(new THREE.PlaneGeometry(), gridMat);
    plainHelper.userData = { lookRole: 'helper' };

    scene.add(subjA, subjB, backdrop, shadowCatcher, plainHelper);
    return {
      scene,
      subjA,
      matA,
      subjB,
      matB,
      backdrop,
      backdropMat,
      shadowCatcher,
      shadowMat,
      plainHelper,
      gridMat,
    };
  }

  it('isolateObjectId + full hides other subjects and restores them after', () => {
    const { scene, subjA, subjB } = buildExportTestScene();
    const cache = new LookMaterialCache();
    const look = createDefaultLook();

    withLookOverrides(
      scene,
      look,
      cache,
      { isolateObjectId: 'obj-a', isolation: 'full' },
      () => {
        expect(subjA.visible).toBe(true);
        expect(subjB.visible).toBe(false);
      },
    );

    expect(subjA.visible).toBe(true);
    expect(subjB.visible).toBe(true);
    cache.dispose();
  });

  it('isolateObjectId + full never hides the scene root or untagged parent groups', () => {
    const scene = new THREE.Scene();
    const untaggedGroup = new THREE.Group();

    const subjOne = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    subjOne.userData = { sceneObjectId: 'char-1' };
    const subjTwo = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    subjTwo.userData = { sceneObjectId: 'char-2' };

    untaggedGroup.add(subjOne);
    scene.add(untaggedGroup, subjTwo);

    const cache = new LookMaterialCache();
    const look = createDefaultLook();

    withLookOverrides(
      scene,
      look,
      cache,
      { isolateObjectId: 'char-1', isolation: 'full' },
      () => {
        expect(scene.visible).toBe(true);
        expect(untaggedGroup.visible).toBe(true);
        expect(subjOne.visible).toBe(true);
        expect(subjTwo.visible).toBe(false);
        expect(subjTwo.material).not.toBeInstanceOf(THREE.MeshBasicMaterial);
      },
    );

    expect(scene.visible).toBe(true);
    expect(untaggedGroup.visible).toBe(true);
    expect(subjOne.visible).toBe(true);
    expect(subjTwo.visible).toBe(true);
    cache.dispose();
  });

  it('isolateObjectId + occluded swaps other subjects to holdout with renderOrder -1 and restores even on throw', () => {
    const { scene, subjA, matA, subjB, matB } = buildExportTestScene();
    const cache = new LookMaterialCache();
    const look = createDefaultLook();

    expect(() =>
      withLookOverrides(
        scene,
        look,
        cache,
        { isolateObjectId: 'obj-a', isolation: 'occluded' },
        () => {
          expect(subjA.visible).toBe(true);
          expect(subjA.material).toBe(matA);
          expect(subjA.renderOrder).toBe(2);

          expect(subjB.visible).toBe(true);
          expect(subjB.renderOrder).toBe(-1);
          const holdout = subjB.material as unknown as THREE.MeshBasicMaterial;
          expect(holdout).toBeInstanceOf(THREE.MeshBasicMaterial);
          expect(holdout.colorWrite).toBe(false);
          expect(holdout.depthWrite).toBe(true);
          throw new Error('holdout boom');
        },
      ),
    ).toThrow('holdout boom');

    expect(subjB.material).toBe(matB);
    expect(subjB.renderOrder).toBe(5);
    expect(subjA.material).toBe(matA);
    expect(subjA.renderOrder).toBe(2);
    cache.dispose();
  });

  it('isolateObjectId + occluded + forceNormalPass keeps holdout on occluders while giving target MeshNormalMaterial', () => {
    const { scene, subjA, matA, subjB, matB } = buildExportTestScene();
    const cache = new LookMaterialCache();
    const look = createDefaultLook();

    withLookOverrides(
      scene,
      look,
      cache,
      { isolateObjectId: 'obj-a', isolation: 'occluded', forceNormalPass: true },
      () => {
        expect(subjA.material).toBeInstanceOf(THREE.MeshNormalMaterial);
        const holdout = subjB.material as unknown as THREE.MeshBasicMaterial;
        expect(holdout).toBeInstanceOf(THREE.MeshBasicMaterial);
        expect(holdout.colorWrite).toBe(false);
        expect(holdout.depthWrite).toBe(true);
        expect(subjB.renderOrder).toBe(-1);
      },
    );

    expect(subjA.material).toBe(matA);
    expect(subjB.material).toBe(matB);
    expect(subjB.renderOrder).toBe(5);
    cache.dispose();
  });

  it('exportPass shadows unhides shadowCatcher while keeping plain helper hidden and applies ShadowMaterial', () => {
    const { scene, subjA, matA, backdrop, backdropMat, shadowCatcher, shadowMat, plainHelper } =
      buildExportTestScene();
    const cache = new LookMaterialCache();
    const look = createDefaultLook();

    shadowCatcher.visible = false;

    withLookOverrides(
      scene,
      look,
      cache,
      { hideHelpers: true, exportPass: 'shadows' },
      () => {
        expect(plainHelper.visible).toBe(false);
        expect(shadowCatcher.visible).toBe(true);
        expect(shadowCatcher.material).toBeInstanceOf(THREE.ShadowMaterial);
        expect((shadowCatcher.material as THREE.ShadowMaterial).transparent).toBe(false);
        expect(subjA.material).toBeInstanceOf(THREE.ShadowMaterial);
        expect(backdrop.material).toBeInstanceOf(THREE.ShadowMaterial);
      },
    );

    expect(plainHelper.visible).toBe(true);
    expect(shadowCatcher.visible).toBe(false);
    expect(shadowCatcher.material).toBe(shadowMat);
    expect(subjA.material).toBe(matA);
    expect(backdrop.material).toBe(backdropMat);
    cache.dispose();
  });

  it('exportPass lighting applies pure-white matte MeshStandardMaterial', () => {
    const { scene, subjA, matA, backdrop, backdropMat } = buildExportTestScene();
    const cache = new LookMaterialCache();
    const look = createDefaultLook();

    withLookOverrides(
      scene,
      look,
      cache,
      { hideHelpers: true, exportPass: 'lighting' },
      () => {
        const lmA = subjA.material as THREE.MeshStandardMaterial;
        expect(lmA).toBeInstanceOf(THREE.MeshStandardMaterial);
        expect(lmA.color.getHexString()).toBe('ffffff');
        expect(lmA.roughness).toBeCloseTo(0.9);
        expect(lmA.metalness).toBe(0);

        const lmBg = backdrop.material as THREE.MeshStandardMaterial;
        expect(lmBg).toBeInstanceOf(THREE.MeshStandardMaterial);
        expect(lmBg.color.getHexString()).toBe('ffffff');
      },
    );

    expect(subjA.material).toBe(matA);
    expect(backdrop.material).toBe(backdropMat);
    cache.dispose();
  });

  it('exportPass colour-id applies exact mapped hex colors from colourIdMap', () => {
    const { scene, subjA, matA, subjB, matB, backdrop, backdropMat } = buildExportTestScene();
    const cache = new LookMaterialCache();
    const look = createDefaultLook();
    const colourIdMap = new Map<string, string>([
      ['obj-a', '#ff2244'],
      ['obj-b', '#11cc88'],
    ]);

    withLookOverrides(
      scene,
      look,
      cache,
      { hideHelpers: true, exportPass: 'colour-id', colourIdMap },
      () => {
        const cmA = subjA.material as unknown as THREE.MeshBasicMaterial;
        const cmB = subjB.material as unknown as THREE.MeshBasicMaterial;
        const cmBg = backdrop.material as unknown as THREE.MeshBasicMaterial;
        expect(cmA).toBeInstanceOf(THREE.MeshBasicMaterial);
        expect(cmA.color.getHexString()).toBe('ff2244');
        expect(cmA.toneMapped).toBe(false);
        expect(cmB.color.getHexString()).toBe('11cc88');
        expect(cmBg.color.getHexString()).toBe('1a1a1a');
      },
    );

    expect(subjA.material).toBe(matA);
    expect(subjB.material).toBe(matB);
    expect(backdrop.material).toBe(backdropMat);
    cache.dispose();
  });
});

describe('FinishShader tile uniforms', () => {
  it('has uFullUvOffset, uFullUvScale, uTilePixelOrigin defaults (0,0), (1,1), (0,0)', () => {
    expect(FinishShader.uniforms.uFullUvOffset.value.x).toBe(0);
    expect(FinishShader.uniforms.uFullUvOffset.value.y).toBe(0);
    expect(FinishShader.uniforms.uFullUvScale.value.x).toBe(1);
    expect(FinishShader.uniforms.uFullUvScale.value.y).toBe(1);
    expect(FinishShader.uniforms.uTilePixelOrigin.value.x).toBe(0);
    expect(FinishShader.uniforms.uTilePixelOrigin.value.y).toBe(0);
  });
});
