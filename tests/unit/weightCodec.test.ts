import { describe, expect, it } from 'vitest';
import { decodeWeights, encodeWeights, RWGT_MAGIC, RWGT_VERSION } from '../../src/rig/weightCodec';

describe('weightCodec (.rwgt)', () => {
  it('round-trips skinIndices and quantized skinWeights', () => {
    const vertexCount = 3;
    const boneCount = 24;
    const skinIndices = new Uint16Array([
      0, 1, 2, 3,
      4, 5, 0, 0,
      10, 11, 12, 13,
    ]);
    const skinWeights = new Float32Array([
      0.5, 0.25, 0.15, 0.1,
      0.7, 0.3, 0, 0,
      1, 0, 0, 0,
    ]);

    const encoded = encodeWeights({ vertexCount, boneCount, skinIndices, skinWeights });
    expect(encoded.byteLength).toBe(16 + vertexCount * 16);
    expect(String.fromCharCode(encoded[0]!, encoded[1]!, encoded[2]!, encoded[3]!)).toBe(RWGT_MAGIC);
    expect(new DataView(encoded.buffer).getUint32(4, true)).toBe(RWGT_VERSION);

    const decoded = decodeWeights(encoded);
    expect(decoded).not.toBeNull();
    if (!decoded) return;

    expect(decoded.vertexCount).toBe(vertexCount);
    expect(decoded.boneCount).toBe(boneCount);
    expect(Array.from(decoded.skinIndices)).toEqual(Array.from(skinIndices));

    for (let v = 0; v < vertexCount; v += 1) {
      const base = v * 4;
      const sum =
        decoded.skinWeights[base]! +
        decoded.skinWeights[base + 1]! +
        decoded.skinWeights[base + 2]! +
        decoded.skinWeights[base + 3]!;
      expect(sum).toBeCloseTo(1, 5);
    }

    for (let i = 0; i < skinWeights.length; i += 1) {
      expect(decoded.skinWeights[i]).toBeCloseTo(skinWeights[i]!, 4);
    }
  });

  it('normalizes non-unit weight sums and preserves all-zero vertex weights', () => {
    const encoded = encodeWeights({
      vertexCount: 2,
      boneCount: 8,
      skinIndices: [1, 2, 0, 0, 0, 0, 0, 0],
      skinWeights: [0.4, 0.4, 0, 0, 0, 0, 0, 0],
    });
    const decoded = decodeWeights(encoded);
    expect(decoded).not.toBeNull();
    if (!decoded) return;

    expect(decoded.skinWeights[0]).toBeCloseTo(0.5, 4);
    expect(decoded.skinWeights[1]).toBeCloseTo(0.5, 4);
    expect(decoded.skinWeights[2]).toBe(0);
    expect(decoded.skinWeights[3]).toBe(0);

    expect(decoded.skinWeights[4]).toBe(0);
    expect(decoded.skinWeights[5]).toBe(0);
    expect(decoded.skinWeights[6]).toBe(0);
    expect(decoded.skinWeights[7]).toBe(0);
  });

  it('returns null on corrupt, truncated, or mismatched buffers without throwing', () => {
    expect(decodeWeights(new Uint8Array(0))).toBeNull();
    expect(decodeWeights(new Uint8Array(15))).toBeNull();

    const valid = encodeWeights({
      vertexCount: 2,
      boneCount: 4,
      skinIndices: new Uint16Array(8),
      skinWeights: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0]),
    });

    // Wrong magic
    const badMagic = valid.slice();
    badMagic[0] = 0x58;
    expect(decodeWeights(badMagic)).toBeNull();

    // Wrong version
    const badVer = valid.slice();
    new DataView(badVer.buffer).setUint32(4, 2, true);
    expect(decodeWeights(badVer)).toBeNull();

    // Truncated body
    expect(decodeWeights(valid.slice(0, valid.byteLength - 4))).toBeNull();

    // Extra trailing bytes
    const extra = new Uint8Array(valid.byteLength + 4);
    extra.set(valid);
    expect(decodeWeights(extra)).toBeNull();
  });
});
