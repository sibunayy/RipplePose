import { describe, it, expect } from 'vitest';
import { HUMAN_BONES, HUMAN_PARENT, MIRROR, OPTIONAL_HUMAN_BONES } from '../../src/rig/humanBones';

describe('humanBones', () => {
  it('MIRROR is an involution and maps left*<->right*', () => {
    for (const b of HUMAN_BONES) {
      expect(MIRROR[MIRROR[b]]).toBe(b);
      if (b.startsWith('left')) expect(MIRROR[b]).toBe('right' + b.slice(4));
      else if (b.startsWith('right')) expect(MIRROR[b]).toBe('left' + b.slice(5));
      else expect(MIRROR[b]).toBe(b);
    }
    expect(MIRROR.leftHand).toBe('rightHand');
  });

  it('HUMAN_PARENT forms a tree rooted at hips', () => {
    expect(HUMAN_PARENT.hips).toBeNull();
    expect(HUMAN_BONES.filter((b) => HUMAN_PARENT[b] === null)).toEqual(['hips']);
    for (const b of HUMAN_BONES) {
      let cur = b;
      let steps = 0;
      while (HUMAN_PARENT[cur] !== null) {
        cur = HUMAN_PARENT[cur]!;
        expect(++steps).toBeLessThan(HUMAN_BONES.length);
      }
      expect(cur).toBe('hips');
    }
    expect(HUMAN_PARENT.neck).toBe('upperChest');
    expect(HUMAN_PARENT.leftUpperArm).toBe('leftShoulder');
    expect(HUMAN_PARENT.leftThumbMetacarpal).toBe('leftHand');
  });

  it('has expected bones', () => {
    expect(HUMAN_BONES.length).toBe(52);
    expect(new Set(HUMAN_BONES).size).toBe(52);
    expect([...OPTIONAL_HUMAN_BONES].sort()).toEqual(['leftToes', 'rightToes', 'upperChest']);
  });
});
