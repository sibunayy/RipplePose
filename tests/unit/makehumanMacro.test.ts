import { describe, expect, it } from 'vitest';
import { calculateTargetStack, defaultMacroInfo, pyRound4, type MacroInfo } from '../../src/makehuman/macro';
import { readManifest } from '../golden/lib';

describe('pyRound4 (Python round(x, 4))', () => {
  it('matches Python on ties and ordinary values', () => {
    expect(pyRound4(0.03125)).toBe(0.0312); // exact tie -> even
    expect(pyRound4(0.09375)).toBe(0.0938); // exact tie -> even
    expect(pyRound4(0.5)).toBe(0.5);
    expect(pyRound4(0.12345)).toBe(0.1235); // binary value is above the tie
    expect(pyRound4(1 / 3)).toBe(0.3333);
  });
});

describe('macro target stack equals MPFB for every golden case', () => {
  const manifest = readManifest();
  it.each(manifest.cases.map((c) => [c.name, c] as const))('%s', (_n, c) => {
    const got = calculateTargetStack(c.macro as unknown as MacroInfo);
    expect(got.map((t) => t[0])).toEqual(c.targetStack.map((t) => t[0]));
    got.forEach((t, i) => expect(t[1]).toBeCloseTo(c.targetStack[i]![1], 12));
  });
  it('default info is the MPFB neutral body (race 0.33 each)', () => {
    expect(defaultMacroInfo().race).toEqual({ asian: 0.33, caucasian: 0.33, african: 0.33 });
    expect(calculateTargetStack(defaultMacroInfo())).toHaveLength(8);
  });
});
