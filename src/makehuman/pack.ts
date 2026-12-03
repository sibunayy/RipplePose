/*
 * Readers for the MakeHuman data packs written by scripts/mh-pack/build.ts.
 * Pure functions on ArrayBuffers: they run on the main thread, in the engine worker and in Node tests.
 *
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE). The data itself is MakeHuman's (CC0).
 */

export const MH_VERTEX_COUNT = 19158;
export const MH_BODY_VERTEX_COUNT = 13380;

export interface MhBase {
  vertexCount: number;
  faceCount: number;
  uvCount: number;
  bodyVertexCount: number;
  /** x,y,z per vertex in MakeHuman space (Y up, decimetres), exactly as base.obj */
  vertices: Float32Array;
  /** u,v per texture coordinate */
  uvs: Float32Array;
  /** 4 vertex indices per quad */
  faceVerts: Uint16Array;
  /** 4 uv indices per quad */
  faceUvs: Uint16Array;
  /** mirror vertex of every vertex */
  mirror: Uint16Array;
  /** 0 middle, 1 left, 2 right */
  side: Uint8Array;
}

function magic(buf: ArrayBuffer, want: string): void {
  const got = String.fromCharCode(...new Uint8Array(buf, 0, 4));
  if (got !== want) throw new Error(`makehuman pack: expected ${want}, got ${JSON.stringify(got)}`);
}

/** base.bin: "MHB1", u32 vertexCount, faceCount, uvCount, bodyVertexCount, then the arrays. */
export function parseBase(buf: ArrayBuffer): MhBase {
  magic(buf, 'MHB1');
  const dv = new DataView(buf);
  const vertexCount = dv.getUint32(4, true);
  const faceCount = dv.getUint32(8, true);
  const uvCount = dv.getUint32(12, true);
  const bodyVertexCount = dv.getUint32(16, true);
  let o = 20;
  const vertices = new Float32Array(buf, o, vertexCount * 3);
  o += vertexCount * 12;
  const uvs = new Float32Array(buf, o, uvCount * 2);
  o += uvCount * 8;
  const faceVerts = new Uint16Array(buf, o, faceCount * 4);
  o += faceCount * 8;
  const faceUvs = new Uint16Array(buf, o, faceCount * 4);
  o += faceCount * 8;
  const mirror = new Uint16Array(buf, o, vertexCount);
  o += vertexCount * 2;
  const side = new Uint8Array(buf, o, vertexCount);
  return { vertexCount, faceCount, uvCount, bodyVertexCount, vertices, uvs, faceVerts, faceUvs, mirror, side };
}

export interface MhTarget {
  /** vertex index of each entry */
  index: Uint16Array;
  /** quantised dx,dy,dz per entry; multiply by `scale` for decimetres */
  delta: Int16Array;
  scale: number;
  /** bytes held in memory, for the cache budget */
  bytes: number;
}

/** targets/**.bin.gz after gunzip: "MHT1", u32 count, f32 scale, u16 index[count], i16 delta[count*3]. */
export function parseTarget(buf: ArrayBuffer): MhTarget {
  magic(buf, 'MHT1');
  const dv = new DataView(buf);
  const n = dv.getUint32(4, true);
  const scale = dv.getFloat32(8, true);
  // copy out of the file buffer so the views are aligned and the file buffer can be dropped
  const index = new Uint16Array(n);
  index.set(new Uint16Array(buf, 12, n));
  const delta = new Int16Array(n * 3);
  const deltaOffset = 12 + n * 2;
  if (deltaOffset % 2 === 0) delta.set(new Int16Array(buf, deltaOffset, n * 3));
  else for (let i = 0; i < n * 3; i++) delta[i] = dv.getInt16(deltaOffset + i * 2, true);
  return { index, delta, scale, bytes: n * 8 };
}

/** The pack path of a target named as MPFB names it (e.g. "macrodetails/universal-female-young-..."). */
export function targetPath(name: string): string {
  return `targets/${name}.bin.gz`;
}
