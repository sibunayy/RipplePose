/*
 * Reader for the wardrobe files written by scripts/mh-clothes/build.ts ("MHG1"): one MakeHuman
 * garment's fitting data (see proxy.ts), triangles, the body vertices it hides and its bone weights.
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE).
 */
import type { ProxyFit } from './proxy';

export interface GarmentHeader {
  id: string;
  slot: string;
  label: string;
  vertexCount: number;
  triangleCount: number;
  deleteCount: number;
  scale: [number, number, number][] | null;
  zDepth: number;
  /** game_engine bone names; skin indices point into this list */
  bones: string[];
  source: string;
  /** vertices of the .obj itself; the rest are UV-seam copies (textured items only) */
  baseVertexCount?: number;
  /** image file next to this one; its presence means the garment carries UVs */
  texture?: string;
}

export interface Garment extends ProxyFit {
  header: GarmentHeader;
  index: Uint16Array;
  /** body (hm08) vertices hidden while this garment is worn */
  deleteVerts: Uint16Array;
  skinIndex: Uint8Array;
  skinWeight: Float32Array;
  /** 2 per vertex (textured items only) */
  uv?: Float32Array;
}

export function parseGarment(buf: ArrayBuffer): Garment {
  const magic = String.fromCharCode(...new Uint8Array(buf, 0, 4));
  if (magic !== 'MHG1') throw new Error(`wardrobe: expected MHG1, got ${JSON.stringify(magic)}`);
  const headerLen = new DataView(buf).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, headerLen))) as GarmentHeader;
  let o = 8 + headerLen;
  const pad = () => (o += (4 - (o % 4)) % 4);
  pad();
  const n = header.vertexCount;
  const take = <T>(make: (b: ArrayBuffer, off: number, len: number) => T, len: number, bytes: number): T => {
    const v = make(buf, o, len);
    o += len * bytes;
    pad();
    return v;
  };
  const refs = take((b, off, len) => new Uint16Array(b, off, len), n * 3, 2);
  const weights = take((b, off, len) => new Float32Array(b, off, len), n * 3, 4);
  const offsets = take((b, off, len) => new Float32Array(b, off, len), n * 3, 4);
  const index = take((b, off, len) => new Uint16Array(b, off, len), header.triangleCount * 3, 2);
  const deleteVerts = take((b, off, len) => new Uint16Array(b, off, len), header.deleteCount, 2);
  const skinIndex = take((b, off, len) => new Uint8Array(b, off, len), n * 4, 1);
  const skinWeight = take((b, off, len) => new Float32Array(b, off, len), n * 4, 4);
  const uv = header.texture ? take((b, off, len) => new Float32Array(b, off, len), n * 2, 4) : undefined;
  return { header, vertexCount: n, refs, weights, offsets, scale: header.scale, index, deleteVerts, skinIndex, skinWeight, uv };
}
