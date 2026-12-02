export const RWGT_MAGIC = 'RWGT';
export const RWGT_VERSION = 1;

const HEADER_BYTES = 16;
const INFLUENCES_PER_VERTEX = 4;

export interface DecodedWeights {
  vertexCount: number;
  boneCount: number;
  skinIndices: Uint16Array;
  skinWeights: Float32Array;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Encodes per-vertex 4-bone skin indices and weights into a compact `.rwgt` binary buffer:
 * 16-byte little-endian header (`RWGT`, version=1, vertexCount, boneCount), followed by
 * `Uint16Array(vertexCount * 4)` indices and quantized `Uint16Array(vertexCount * 4)` weights.
 */
export function encodeWeights(params: {
  vertexCount: number;
  boneCount: number;
  skinIndices: Uint16Array | ArrayLike<number>;
  skinWeights: Float32Array | ArrayLike<number>;
}): Uint8Array {
  const vertexCount = Math.max(0, Math.floor(params.vertexCount));
  const boneCount = Math.max(0, Math.floor(params.boneCount));
  const count = vertexCount * INFLUENCES_PER_VERTEX;
  const indicesBytes = count * 2;
  const totalBytes = HEADER_BYTES + indicesBytes + count * 2;

  const out = new Uint8Array(totalBytes);
  const view = new DataView(out.buffer);

  out[0] = RWGT_MAGIC.charCodeAt(0);
  out[1] = RWGT_MAGIC.charCodeAt(1);
  out[2] = RWGT_MAGIC.charCodeAt(2);
  out[3] = RWGT_MAGIC.charCodeAt(3);
  view.setUint32(4, RWGT_VERSION, true);
  view.setUint32(8, vertexCount, true);
  view.setUint32(12, boneCount, true);

  const { skinIndices, skinWeights } = params;
  for (let i = 0; i < count; i += 1) {
    const rawIdx = i < skinIndices.length ? skinIndices[i]! : 0;
    const idx = Number.isFinite(rawIdx) ? Math.max(0, Math.min(0xffff, Math.floor(rawIdx))) : 0;
    view.setUint16(HEADER_BYTES + i * 2, idx, true);

    const rawW = i < skinWeights.length ? skinWeights[i]! : 0;
    const quantized = Math.round(clamp01(rawW) * 65535);
    view.setUint16(HEADER_BYTES + indicesBytes + i * 2, quantized, true);
  }

  return out;
}

/**
 * Decodes a `.rwgt` binary buffer, re-normalizing each vertex's 4 weights to sum `1.0` when > 0.
 * Returns `null` on any malformed or truncated input (never throws).
 */
export function decodeWeights(bytes: Uint8Array): DecodedWeights | null {
  try {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength < HEADER_BYTES) {
      return null;
    }

    if (
      bytes[0] !== RWGT_MAGIC.charCodeAt(0) ||
      bytes[1] !== RWGT_MAGIC.charCodeAt(1) ||
      bytes[2] !== RWGT_MAGIC.charCodeAt(2) ||
      bytes[3] !== RWGT_MAGIC.charCodeAt(3)
    ) {
      return null;
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const version = view.getUint32(4, true);
    if (version !== RWGT_VERSION) {
      return null;
    }

    const vertexCount = view.getUint32(8, true);
    const boneCount = view.getUint32(12, true);
    const count = vertexCount * INFLUENCES_PER_VERTEX;
    const indicesBytes = count * 2;
    const expectedBytes = HEADER_BYTES + indicesBytes + count * 2;
    if (!Number.isSafeInteger(expectedBytes) || bytes.byteLength !== expectedBytes) {
      return null;
    }

    const skinIndices = new Uint16Array(count);
    const skinWeights = new Float32Array(count);

    for (let i = 0; i < count; i += 1) {
      skinIndices[i] = view.getUint16(HEADER_BYTES + i * 2, true);
      skinWeights[i] = view.getUint16(HEADER_BYTES + indicesBytes + i * 2, true) / 65535;
    }

    for (let v = 0; v < vertexCount; v += 1) {
      const base = v * INFLUENCES_PER_VERTEX;
      const w0 = skinWeights[base]!;
      const w1 = skinWeights[base + 1]!;
      const w2 = skinWeights[base + 2]!;
      const w3 = skinWeights[base + 3]!;
      const sum = w0 + w1 + w2 + w3;
      if (sum > 0) {
        const inv = 1 / sum;
        skinWeights[base] = w0 * inv;
        skinWeights[base + 1] = w1 * inv;
        skinWeights[base + 2] = w2 * inv;
        skinWeights[base + 3] = w3 * inv;
      }
    }

    return {
      vertexCount,
      boneCount,
      skinIndices,
      skinWeights,
    };
  } catch {
    return null;
  }
}
