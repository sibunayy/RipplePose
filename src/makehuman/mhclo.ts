/*
 * MakeHuman .mhclo files (clothes, hair, shoes): how each garment vertex hangs off the body.
 *
 * Port of MPFB 2.0.18 `entities/clothes/mhclo.py`, `Mhclo.load` (lines 41-180). Differences, none of
 * which change a value:
 *   - offsets are kept in MakeHuman's own frame (x, y up, z front) instead of being turned into
 *     Blender's (d0, -d2, d1) (line 129); proxy.ts scales each axis by the matching size, as
 *     `fit_clothes_to_human` does after its own axis swap (clothesservice.py 186-188, 236).
 *   - material, weights-file and tag lines are not needed by RipplePose and are skipped.
 *
 * MPFB is GPL-3.0-or-later, (c) the MakeHuman Community; this port is distributed under the same
 * licence (see LICENSE).
 */

export interface MhcloVert {
  verts: [number, number, number];
  weights: [number, number, number];
  /** MakeHuman frame: x, y (up), z (front), in the base mesh's decimetres */
  offsets: [number, number, number];
}

export interface Mhclo {
  name: string;
  license: string;
  objFile: string | null;
  /** [vertex a, vertex b, reference distance] per axis, MakeHuman axes */
  xScale: [number, number, number] | null;
  yScale: [number, number, number] | null;
  zScale: [number, number, number] | null;
  zDepth: number;
  verts: MhcloVert[];
  delete: boolean;
  delverts: number[];
  uuid: string | null;
}

/** `Mhclo.load` (mhclo.py 41-180) on the file's text. */
export function parseMhclo(text: string): Mhclo {
  const m: Mhclo = {
    name: 'imported_cloth',
    license: 'CC0',
    objFile: null,
    xScale: null,
    yScale: null,
    zScale: null,
    zDepth: 50,
    verts: [],
    delete: false,
    delverts: [],
    uuid: null,
  };
  let status = '';
  const isNumeric = (w: string) => /^[0-9]+$/.test(w); // Python str.isnumeric for ASCII
  for (const line of text.split('\n')) {
    const words = line.split(/\s+/).filter(Boolean);
    const l = words.length;
    if (l === 0) {
      status = '';
      continue;
    }
    if (words[0] === '#') {
      if (l > 2) {
        const key = words[1]!.toLowerCase();
        if (key.includes('license')) {
          const lower = line.toLowerCase();
          if (lower.includes('by')) m.license = 'CC-BY';
          else if (lower.includes('apgl')) m.license = 'AGPL';
        }
      }
      continue;
    }
    if (words[0] === 'material' || words[0]!.startsWith('vertexboneweights')) continue;

    if (status === 'v') {
      if (!isNumeric(words[0]!)) {
        status = '';
        continue;
      }
      if (l === 1) {
        const v = Number(words[0]);
        m.verts.push({ verts: [v, v, v], weights: [1, 0, 0], offsets: [0, 0, 0] });
      } else {
        const n = words.slice(0, 9).map(Number);
        m.verts.push({ verts: [n[0]!, n[1]!, n[2]!], weights: [n[3]!, n[4]!, n[5]!], offsets: [n[6]!, n[7]!, n[8]!] });
      }
      continue;
    } else if (status === 'd') {
      if (!isNumeric(words[0]!)) {
        status = '';
        continue;
      }
      let sequence = false;
      let v0 = 0;
      for (const w of words) {
        if (w === '-') sequence = true;
        else {
          const v1 = Number(w);
          if (sequence) {
            for (let vn = v0; vn <= v1; vn++) m.delverts.push(vn);
            sequence = false;
          } else m.delverts.push(v1);
          v0 = v1;
        }
      }
      continue;
    }

    const key = words[0]!;
    status = '';
    if (key === 'obj_file') m.objFile = words[1] ?? null;
    else if (key === 'verts') {
      if (l > 1) status = 'v';
    } else if (key === 'x_scale') m.xScale = [Number(words[1]), Number(words[2]), Number(words[3])];
    else if (key === 'y_scale') m.yScale = [Number(words[1]), Number(words[2]), Number(words[3])];
    else if (key === 'z_scale') m.zScale = [Number(words[1]), Number(words[2]), Number(words[3])];
    else if (key === 'name') m.name = words[1]!;
    else if (key === 'z_depth') m.zDepth = Math.trunc(Number(words[1]));
    else if (key === 'uuid') m.uuid = words[1]!;
    else if (key === 'delete_verts') {
      m.delete = true;
      status = 'd';
    }
  }
  return m;
}

/** Vertices and polygons of a Wavefront .obj, in file order (Blender's importer keeps that order). */
export function parseObj(text: string): { vertices: number[]; polygons: number[][]; uvs: number[]; polygonUvs: number[][] } {
  const vertices: number[] = [];
  const uvs: number[] = [];
  const polygons: number[][] = [];
  const polygonUvs: number[][] = [];
  for (const line of text.split('\n')) {
    if (line.startsWith('v ')) {
      const p = line.trim().split(/\s+/);
      vertices.push(Number(p[1]), Number(p[2]), Number(p[3]));
    } else if (line.startsWith('vt ')) {
      const p = line.trim().split(/\s+/);
      uvs.push(Number(p[1]), Number(p[2]));
    } else if (line.startsWith('f ')) {
      const p = line.trim().split(/\s+/).slice(1);
      const count = vertices.length / 3;
      const uvCount = uvs.length / 2;
      polygons.push(p.map((t) => {
        const i = Number(t.split('/')[0]);
        return i < 0 ? count + i : i - 1;
      }));
      polygonUvs.push(p.map((t) => {
        const raw = t.split('/')[1];
        if (!raw) return -1;
        const i = Number(raw);
        return i < 0 ? uvCount + i : i - 1;
      }));
    }
  }
  return { vertices, polygons, uvs, polygonUvs };
}
