/*
 * Fitting MakeHuman garments (clothes, hair, shoes) to the current body.
 *
 * Port of MPFB 2.0.18 `services/clothesservice.py`:
 *   - fitProxy:           `fit_clothes_to_human`, lines 121-258 (the per-vertex formula, 225-241)
 *   - conservativeMask:   `_conservative_mask`, lines 260-293
 *   - deleteVertices:     `update_delete_group`, lines 295-350 (the vertex list it builds)
 *   - interpolateWeights: `interpolate_weights`, lines 426-522
 * MPFB works in Blender's Z-up frame and swaps the offset axes on load (`mhclo.py` 129) and back on
 * use (clothesservice.py 236); here everything stays in MakeHuman's own Y-up frame, so each offset
 * axis is scaled by the size measured along the same axis, which is the same arithmetic.
 *
 * MPFB is GPL-3.0-or-later, (c) the MakeHuman Community; this port is distributed under the same
 * licence (see LICENSE).
 */
import type { MhcloVert } from './mhclo';

/** What the runtime needs of a garment to fit it (built from a .mhclo by scripts/mh-clothes). */
export interface ProxyFit {
  vertexCount: number;
  /** 3 body vertex indices per garment vertex */
  refs: Uint16Array | Uint32Array;
  /** 3 weights per garment vertex */
  weights: Float32Array;
  /** 3 offsets per garment vertex, MakeHuman frame (x, y up, z front), body units */
  offsets: Float32Array;
  /** [a, b, reference] per MakeHuman axis x, y, z; null when the file has none */
  scale: [number, number, number][] | null;
}

export function proxyFitFromMhclo(verts: readonly MhcloVert[], scale: ProxyFit['scale']): ProxyFit {
  const n = verts.length;
  const refs = new Uint32Array(n * 3);
  const weights = new Float32Array(n * 3);
  const offsets = new Float32Array(n * 3);
  verts.forEach((v, i) => {
    refs.set(v.verts, i * 3);
    weights.set(v.weights, i * 3);
    offsets.set(v.offsets, i * 3);
  });
  return { vertexCount: n, refs, weights, offsets, scale };
}

/**
 * Garment vertex positions on a body (`fit_clothes_to_human`). `body` holds all 19,158 hm08 vertex
 * positions (x, y up, z front) in any unit; the result is in the same unit and frame.
 * `fallbackScale` is MPFB's `scale_factor` used when the file names no scale vertices (line 165).
 */
export function fitProxy(p: ProxyFit, body: ArrayLike<number>, out: Float32Array<ArrayBuffer> = new Float32Array(p.vertexCount * 3), fallbackScale = 1): Float32Array<ArrayBuffer> {
  const count = body.length / 3;
  let sx = fallbackScale;
  let sy = fallbackScale;
  let sz = fallbackScale;
  if (p.scale) {
    const [x, y, z] = p.scale as [[number, number, number], [number, number, number], [number, number, number]];
    // MPFB lines 169-178: give up when a scale vertex is outside the mesh (the same bounds, incl. its x[1] > test)
    if (x[0] >= count || x[1] > count || y[0] >= count || y[1] >= count || z[0] >= count || z[1] >= count) {
      throw new Error('Cannot refit as we are not inside');
    }
    sx = Math.abs(body[x[0] * 3]! - body[x[1] * 3]!) / x[2];
    sy = Math.abs(body[y[0] * 3 + 1]! - body[y[1] * 3 + 1]!) / y[2];
    sz = Math.abs(body[z[0] * 3 + 2]! - body[z[1] * 3 + 2]!) / z[2];
  }
  const { refs, weights: w, offsets: d } = p;
  for (let i = 0; i < p.vertexCount; i++) {
    const a = refs[i * 3]!;
    const b = refs[i * 3 + 1]!;
    const c = refs[i * 3 + 2]!;
    // line 229: not inside the mesh, no chance (the vertex keeps its previous position)
    if (a >= count || b > count || c >= count) continue;
    const wa = w[i * 3]!;
    const wb = w[i * 3 + 1]!;
    const wc = w[i * 3 + 2]!;
    for (let k = 0; k < 3; k++) {
      const s = k === 0 ? sx : k === 1 ? sy : sz;
      out[i * 3 + k] = wa * body[a * 3 + k]! + wb * body[b * 3 + k]! + wc * body[c * 3 + k]! + d[i * 3 + k]! * s;
    }
  }
  return out;
}

/**
 * `_conservative_mask`: drop from the list every vertex of a face that is only partly in it, so
 * the body never shows a hole wider than the garment. Faces are quads (4 indices each).
 * Like MPFB, the list is sorted and each removal takes out one occurrence.
 */
export function conservativeMask(faceVerts: ArrayLike<number>, vertexCount: number, list: number[]): number[] {
  const out = [...list].sort((a, b) => a - b);
  const count = new Map<number, number>();
  for (const v of out) count.set(v, (count.get(v) ?? 0) + 1);
  const vertexToFace: number[][] = Array.from({ length: vertexCount }, () => []);
  const faces = faceVerts.length / 4;
  for (let f = 0; f < faces; f++) for (let k = 0; k < 4; k++) vertexToFace[faceVerts[f * 4 + k]!]!.push(f);
  const relevant = new Set<number>();
  for (const v of out) for (const f of vertexToFace[v]!) relevant.add(f);
  const partial: number[] = [];
  for (const f of relevant) {
    for (let k = 0; k < 4; k++) {
      if (!count.get(faceVerts[f * 4 + k]!)) {
        partial.push(f);
        break;
      }
    }
  }
  for (const f of partial) {
    for (let k = 0; k < 4; k++) {
      const v = faceVerts[f * 4 + k]!;
      const c = count.get(v) ?? 0;
      if (c > 0) count.set(v, c - 1);
    }
  }
  const result: number[] = [];
  for (const v of out) {
    const c = count.get(v) ?? 0;
    if (c > 0) {
      result.push(v);
      count.set(v, c - 1);
    }
  }
  return result;
}

/** The body vertices a garment hides (`update_delete_group`, lines 319-330). */
export function deleteVertices(delverts: readonly number[], faceVerts: ArrayLike<number>, vertexCount: number): number[] {
  const list = delverts.filter((v) => v < vertexCount).map((v) => Math.trunc(v));
  return [...new Set(conservativeMask(faceVerts, vertexCount, list))].sort((a, b) => a - b);
}

/**
 * `interpolate_weights`: each garment vertex takes the bone weights of its 3 body vertices, mixed
 * by its 3 weights and divided by their sum; weights at or below 0.001 are dropped (line 495).
 * Blender stores vertex-group weights clamped to 0…1.
 * `bodyWeights[bone]` lists [body vertex, weight].
 */
export function interpolateWeights(
  p: ProxyFit,
  bones: readonly string[],
  bodyWeights: readonly { verts: ArrayLike<number>; weights: ArrayLike<number> }[],
  bodyVertexCount: number,
): Map<number, number>[] {
  const perVertex: Map<number, number>[] = Array.from({ length: bodyVertexCount }, () => new Map());
  bones.forEach((_, bi) => {
    const { verts, weights } = bodyWeights[bi]!;
    for (let k = 0; k < verts.length; k++) {
      const m = perVertex[verts[k]!]!;
      m.set(bi, (m.get(bi) ?? 0) + weights[k]!);
    }
  });
  const out: Map<number, number>[] = [];
  for (let i = 0; i < p.vertexCount; i++) {
    const groups = new Map<number, number>();
    let sum = 0;
    for (let j = 0; j < 3; j++) {
      const assigned = p.weights[i * 3 + j]!;
      sum += assigned;
      for (const [bi, gw] of perVertex[p.refs[i * 3 + j]!]!) groups.set(bi, (groups.get(bi) ?? 0) + gw * assigned);
    }
    const res = new Map<number, number>();
    for (const [bi, g] of groups) {
      const avg = g / sum;
      if (avg > 0.001) res.set(bi, Math.min(1, avg));
    }
    out.push(res);
  }
  return out;
}
