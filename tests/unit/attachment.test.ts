import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { createDefaultDoc } from '../../src/doc/defaults';
import { attachPropToBone, addCharacter, addProp, detachProp } from '../../src/doc/objectOps';
import { isProp } from '../../src/doc/types';
import {
  attachmentWorldPose,
  resolveAttachedWorldMatrix,
  socketFor,
  worldTransformToAttachment,
} from '../../src/scene/attachment';
import { PROP_LIBRARY } from '../../src/scene/props';
import { useScene } from '../../src/store/sceneStore';
import { deleteObjectById } from '../../src/ui/actions';
import { setViewportBridge, type ViewportBridge } from '../../src/viewport/viewportBridge';

describe('socketFor', () => {
  it('returns the declared grip when attaching to the preferred bone', () => {
    const swordSocket = socketFor('sword', 'rightHand');
    const grip = PROP_LIBRARY.sword.grip!;
    expect(swordSocket.localPosition).toEqual(grip.localPosition);
    expect(swordSocket.localQuat).toEqual(grip.localQuat);
    // Must return fresh copies, not alias PROP_LIBRARY arrays.
    expect(swordSocket.localPosition).not.toBe(grip.localPosition);
    expect(swordSocket.localQuat).not.toBe(grip.localQuat);

    const hatSocket = socketFor('hat', 'head');
    expect(hatSocket.localPosition).toEqual(PROP_LIBRARY.hat.grip!.localPosition);
  });

  it('mirrors X position and quaternion cleanly on the opposite hand or arm', () => {
    const rightSword = socketFor('sword', 'rightHand');
    const leftSword = socketFor('sword', 'leftHand');
    expect(leftSword.localPosition[0]).toBeCloseTo(-rightSword.localPosition[0], 6);
    expect(leftSword.localPosition[1]).toBeCloseTo(rightSword.localPosition[1], 6);
    expect(leftSword.localPosition[2]).toBeCloseTo(rightSword.localPosition[2], 6);
    expect(leftSword.localQuat).toEqual([
      rightSword.localQuat[0],
      -rightSword.localQuat[1] === 0 ? 0 : -rightSword.localQuat[1],
      -rightSword.localQuat[2] === 0 ? 0 : -rightSword.localQuat[2],
      rightSword.localQuat[3],
    ]);

    const leftShield = socketFor('shield', 'leftLowerArm');
    const rightShield = socketFor('shield', 'rightLowerArm');
    expect(rightShield.localPosition[0]).toBeCloseTo(-leftShield.localPosition[0], 6);
    expect(rightShield.localQuat[1]).toBeCloseTo(-leftShield.localQuat[1], 6);
    expect(rightShield.localQuat[2]).toBeCloseTo(-leftShield.localQuat[2], 6);
  });

  it('provides anatomical fallback offsets for other bones and non-grip props', () => {
    expect(socketFor('cube', 'head')).toEqual({ localPosition: [0, 0.14, 0], localQuat: [0, 0, 0, 1] });
    expect(socketFor('cube', 'leftHand')).toEqual({ localPosition: [0, 0.06, 0.02], localQuat: [0, 0, 0, 1] });
    expect(socketFor('sword', 'spine')).toEqual({ localPosition: [0, 0, 0], localQuat: [0, 0, 0, 1] });
  });
});

describe('resolveAttachedWorldMatrix & detach round-trip', () => {
  it('tracks rotating bone world matrices accurately', () => {
    const attachment = {
      objectId: 'char-1',
      bone: 'rightHand' as const,
      localPosition: [0.05, 0.1, -0.02] as [number, number, number],
      localQuat: [0, 0, 0, 1] as [number, number, number, number],
    };

    const boneMatA = new THREE.Matrix4().compose(
      new THREE.Vector3(0.4, 1.1, 0.2),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0)),
      new THREE.Vector3(1, 1, 1),
    );
    const out = new THREE.Matrix4();
    resolveAttachedWorldMatrix(boneMatA, attachment, [1, 1, 1], out);
    const posA = new THREE.Vector3().setFromMatrixPosition(out);

    // Rotate bone 90° around Y: local +X (0.05) rotates to -Z (-0.05), local -Z (-0.02) rotates to -X (-0.02).
    const boneMatB = new THREE.Matrix4().compose(
      new THREE.Vector3(0.4, 1.1, 0.2),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0)),
      new THREE.Vector3(1, 1, 1),
    );
    resolveAttachedWorldMatrix(boneMatB, attachment, [2, 2, 2], out);
    const posB = new THREE.Vector3();
    const quatB = new THREE.Quaternion();
    const scaleB = new THREE.Vector3();
    out.decompose(posB, quatB, scaleB);

    expect(posA.x).toBeCloseTo(0.45, 5);
    expect(posA.y).toBeCloseTo(1.2, 5);
    expect(posA.z).toBeCloseTo(0.18, 5);

    expect(posB.x).toBeCloseTo(0.38, 5);
    expect(posB.y).toBeCloseTo(1.2, 5);
    expect(posB.z).toBeCloseTo(0.15, 5);
    expect(scaleB.x).toBeCloseTo(2, 5);
    expect(scaleB.y).toBeCloseTo(2, 5);
    expect(scaleB.z).toBeCloseTo(2, 5);
  });

  it('round-trips world position and rotation through attachmentWorldPose and detachProp within 1e-5', () => {
    const d = createDefaultDoc();
    const sword = addProp(d, 'sword');
    expect(attachPropToBone(d, sword.id, 'char-1', 'rightHand')).toBe(true);

    const boneWorld = new THREE.Matrix4().compose(
      new THREE.Vector3(-0.35, 1.28, 0.42),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0.45, -0.8, 0.35, 'XYZ')),
      new THREE.Vector3(1, 1, 1),
    );

    const attachedWorld = resolveAttachedWorldMatrix(boneWorld, sword.attachment!, [1, 1, 1]);
    const worldPose = attachmentWorldPose(boneWorld, sword.attachment!);

    expect(detachProp(d, sword.id, worldPose)).toBe(true);
    expect(sword.attachment).toBeUndefined();

    const detachedWorld = new THREE.Matrix4().compose(
      new THREE.Vector3(...sword.position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...sword.rotation, 'XYZ')),
      new THREE.Vector3(1, 1, 1),
    );

    const pAttached = new THREE.Vector3().setFromMatrixPosition(attachedWorld);
    const pDetached = new THREE.Vector3().setFromMatrixPosition(detachedWorld);
    expect(pDetached.distanceTo(pAttached)).toBeLessThan(1e-5);

    // Check transformed basis vectors / test point match within 1e-5.
    const probe = new THREE.Vector3(0.3, 0.9, -0.4);
    const tAttached = probe.clone().applyMatrix4(attachedWorld);
    const tDetached = probe.clone().applyMatrix4(detachedWorld);
    expect(tDetached.distanceTo(tAttached)).toBeLessThan(1e-5);

    // Also verify worldTransformToAttachment round-trips back to worldPose.
    const back = worldTransformToAttachment(boneWorld, sword.position, sword.rotation);
    const backPose = attachmentWorldPose(boneWorld, {
      objectId: 'char-1',
      bone: 'rightHand',
      ...back,
    });
    expect(backPose.position[0]).toBeCloseTo(worldPose.position[0], 5);
    expect(backPose.position[1]).toBeCloseTo(worldPose.position[1], 5);
    expect(backPose.position[2]).toBeCloseTo(worldPose.position[2], 5);
  });
});

describe('deleteObjectById with attached props', () => {
  afterEach(() => {
    setViewportBridge(null);
    useScene.getState().replaceDoc(createDefaultDoc());
  });

  it('preserves a surviving attached prop world pose when its host character is deleted', () => {
    const d = createDefaultDoc();
    const char2 = addCharacter(d, [2, 0, 0]);
    const sword = addProp(d, 'sword', [0, 0, 0]);
    expect(attachPropToBone(d, sword.id, char2, 'rightHand')).toBe(true);
    useScene.getState().replaceDoc(d);

    const boneWorld = new THREE.Matrix4().compose(
      new THREE.Vector3(2.3, 1.15, 0.25),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 0.6, -0.3, 'XYZ')),
      new THREE.Vector3(1, 1, 1),
    );
    const expected = attachmentWorldPose(boneWorld, sword.attachment!);

    setViewportBridge({
      getBoneWorldMatrix: (objectId, bone) => (objectId === char2 && bone === 'rightHand' ? boneWorld.clone() : null),
    } as Partial<ViewportBridge> as ViewportBridge);

    expect(deleteObjectById(char2)).toBe(true);

    const nextDoc = useScene.getState().doc;
    expect(nextDoc.objects[char2]).toBeUndefined();
    const surviving = nextDoc.objects[sword.id];
    expect(isProp(surviving)).toBe(true);
    if (!isProp(surviving)) return;
    expect(surviving.attachment).toBeUndefined();
    expect(surviving.position[0]).toBeCloseTo(expected.position[0], 5);
    expect(surviving.position[1]).toBeCloseTo(expected.position[1], 5);
    expect(surviving.position[2]).toBeCloseTo(expected.position[2], 5);
    expect(surviving.rotation[0]).toBeCloseTo(expected.rotation[0], 5);
    expect(surviving.rotation[1]).toBeCloseTo(expected.rotation[1], 5);
    expect(surviving.rotation[2]).toBeCloseTo(expected.rotation[2], 5);

    // Undo restores both the deleted character and the attachment.
    useScene.getState().undo();
    const undone = useScene.getState().doc.objects[sword.id];
    expect(isProp(undone) && undone.attachment?.objectId).toBe(char2);
  });
});
