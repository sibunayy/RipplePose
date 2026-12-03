/*
 * Render topology for the MakeHuman figure: which faces of the hm08 base mesh are drawn, the
 * triangle list, and the per-vertex skin influences for the game_engine rig.
 *
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE). The data is MakeHuman's (CC0).
 *
 * What is drawn: MPFB hides every helper and joint cube on the base mesh (only the "body" faces
 * stay visible) and adds eyes as a separate proxy. Until proxies arrive (Phase 4) the figure shows
 * MakeHuman's own eyeball helpers, `helper-l-eye` / `helper-r-eye`, which sit exactly in the eye
 * sockets and morph with every target. No vertex is moved or invented.
 *
 * Skin influences: three.js skins with at most 4 bones per vertex. A vertex with more keeps its
 * 4 largest weights, renormalised to sum 1, which is what Blender's glTF exporter does by
 * default (the old mannequin.glb was made that way). Open question Q7 in docs/makehuman-port.md
 * tracks matching MPFB's full influence list for the pose golden tests (Phase 5).
 */
import type { MhBase } from './pack';

export const RENDER_FACE_GROUPS = ['body', 'helper-l-eye', 'helper-r-eye'] as const;

export interface FaceGroup {
  name: string;
  start: number;
  count: number;
}

export interface MhWeights {
  /** bone names, sorted (file order) */
  bones: string[];
  /** per bone: vertex indices and weights */
  lists: { verts: Uint16Array; weights: Float32Array }[];
}

/** weights.*.bin: "MHW1", u32 headerBytes, JSON {bones, counts}, pad to 4, then per bone u16 verts (pad 4) + f32 weights. */
export function parseWeights(buf: ArrayBuffer): MhWeights {
  const magic = String.fromCharCode(...new Uint8Array(buf, 0, 4));
  if (magic !== 'MHW1') throw new Error(`makehuman pack: expected MHW1, got ${JSON.stringify(magic)}`);
  const dv = new DataView(buf);
  const hl = dv.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl))) as { bones: string[]; counts: number[] };
  let o = 8 + hl + ((4 - (hl % 4)) % 4);
  const lists = header.bones.map((_, i) => {
    const n = header.counts[i]!;
    const verts = new Uint16Array(buf.slice(o, o + n * 2));
    o += n * 2 + ((4 - ((n * 2) % 4)) % 4);
    const weights = new Float32Array(buf.slice(o, o + n * 4));
    o += n * 4;
    return { verts, weights };
  });
  return { bones: header.bones, lists };
}

export interface RenderTopology {
  /** render vertex -> base-mesh vertex */
  renderToMh: Uint16Array;
  /** triangle list over render vertices */
  index: Uint16Array | Uint32Array;
  /** 4 bone indices per render vertex, indexing `boneOrder` */
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  boneOrder: string[];
  /** render vertices that had more than 4 influences (trimmed) */
  trimmedVertices: number;
}

/**
 * Faces of the given groups, quads split (a, b, c) + (a, c, d) like three.js / Blender's
 * triangulation of a planar quad; degenerate MakeHuman "triangles" (a quad repeating its last
 * index) give one triangle.
 */
export function buildRenderTopology(
  base: MhBase,
  faceGroups: FaceGroup[],
  weights: MhWeights,
  boneOrder: string[],
  groups: readonly string[] = RENDER_FACE_GROUPS,
): RenderTopology {
  const want = new Set(groups);
  const faces: number[] = [];
  for (const g of faceGroups) if (want.has(g.name)) for (let f = g.start; f < g.start + g.count; f++) faces.push(f);
  faces.sort((a, b) => a - b);

  const mhToRender = new Int32Array(base.vertexCount).fill(-1);
  const renderToMh: number[] = [];
  const tri: number[] = [];
  const fv = base.faceVerts;
  const vid = (mh: number) => {
    let r = mhToRender[mh]!;
    if (r < 0) {
      r = renderToMh.length;
      mhToRender[mh] = r;
      renderToMh.push(mh);
    }
    return r;
  };
  for (const f of faces) {
    const a = vid(fv[f * 4]!);
    const b = vid(fv[f * 4 + 1]!);
    const c = vid(fv[f * 4 + 2]!);
    const d = vid(fv[f * 4 + 3]!);
    tri.push(a, b, c);
    if (d !== c && d !== a) tri.push(a, c, d);
  }

  // Gather every influence per render vertex.
  const boneIndex = new Map(boneOrder.map((b, i) => [b, i]));
  const infl: [number, number][][] = renderToMh.map(() => []);
  weights.bones.forEach((name, bi) => {
    const target = boneIndex.get(name);
    if (target === undefined) throw new Error(`skin weights name bone ${name}, which the rig lacks`);
    const { verts, weights: w } = weights.lists[bi]!;
    for (let i = 0; i < verts.length; i++) {
      const r = mhToRender[verts[i]!]!;
      if (r >= 0 && w[i]! > 0) infl[r]!.push([target, w[i]!]);
    }
  });
  const n = renderToMh.length;
  const skinIndex = new Uint16Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  let trimmed = 0;
  infl.forEach((list, v) => {
    if (list.length === 0) throw new Error(`render vertex ${v} (base ${renderToMh[v]}) has no skin weight`);
    if (list.length > 4) trimmed++;
    list.sort((p, q) => q[1] - p[1] || p[0] - q[0]);
    const top = list.slice(0, 4);
    const sum = top.reduce((s, e) => s + e[1], 0);
    top.forEach(([bi, w], k) => {
      skinIndex[v * 4 + k] = bi;
      skinWeight[v * 4 + k] = w / sum;
    });
  });
  const index = n < 65536 ? Uint16Array.from(tri) : Uint32Array.from(tri);
  return { renderToMh: Uint16Array.from(renderToMh), index, skinIndex, skinWeight, boneOrder, trimmedVertices: trimmed };
}

/** Area-weighted vertex normals (the same sum three.js computeVertexNormals makes), normalised. */
export function computeNormals(pos: Float32Array, index: ArrayLike<number>, out = new Float32Array(pos.length)): Float32Array {
  out.fill(0);
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t]! * 3;
    const b = index[t + 1]! * 3;
    const c = index[t + 2]! * 3;
    const e1x = pos[b]! - pos[a]!;
    const e1y = pos[b + 1]! - pos[a + 1]!;
    const e1z = pos[b + 2]! - pos[a + 2]!;
    const e2x = pos[c]! - pos[a]!;
    const e2y = pos[c + 1]! - pos[a + 1]!;
    const e2z = pos[c + 2]! - pos[a + 2]!;
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    out[a] += nx;
    out[a + 1] += ny;
    out[a + 2] += nz;
    out[b] += nx;
    out[b + 1] += ny;
    out[b + 2] += nz;
    out[c] += nx;
    out[c + 1] += ny;
    out[c + 2] += nz;
  }
  for (let i = 0; i < out.length; i += 3) {
    const l = Math.hypot(out[i]!, out[i + 1]!, out[i + 2]!) || 1;
    out[i] /= l;
    out[i + 1] /= l;
    out[i + 2] /= l;
  }
  return out;
}

/** Copy the render subset of full base-mesh positions (x,y,z per vertex). */
export function gatherRender(full: ArrayLike<number>, renderToMh: Uint16Array, out = new Float32Array(renderToMh.length * 3)): Float32Array {
  for (let r = 0; r < renderToMh.length; r++) {
    const m = renderToMh[r]! * 3;
    out[r * 3] = full[m]!;
    out[r * 3 + 1] = full[m + 1]!;
    out[r * 3 + 2] = full[m + 2]!;
  }
  return out;
}
