/*
 * Skeleton fitting: places every bone of a MakeHuman rig on the morphed body.
 *
 * Port of MPFB 2.0.18 `entities/rig.py`:
 *   - `build_basemesh_position_info`, lines 864-940: a joint cube's position is the plain mean of the
 *     (shape-keyed) positions of every vertex in a vertex group whose name contains "joint"
 *   - `get_best_location_from_strategy`, lines 272-300: CUBE / VERTEX / MEAN / XYZ strategies, plus
 *     `offset x relative_scale`, falling back to `default_position`
 *   - `create_bones` / `reposition_edit_bone`, lines 356-420: roll is set from the definition, then
 *     head and tail; `_align_roll_by_strategy` (302-341) only runs for bones with a `roll_strategy`
 *     (the game_engine rig has none, so its rolls are the stored values)
 * and of Blender's edit-bone matrix (`ED_armature_ebone_to_mat3` -> `vec_roll_to_mat3`), from
 * Blender at the bpy 5.3.0 build hash 02f0899d78e3:
 *   - `vec_roll_to_mat3_normalized`, source/blender/blenkernel/intern/armature.cc 2743-2870
 *   - `axis_angle_normalized_to_mat3(_ex)`, source/blender/blenlib/intern/math_rotation_c.cc 1138-1176
 *
 * MPFB is GPL-3.0-or-later, (c) the MakeHuman Community; Blender is GPL-2.0-or-later, (c) the
 * Blender Foundation. This port is distributed under GPL-3.0-or-later (see LICENSE).
 *
 * Frames: the engine works in the golden/Three frame (metres, Y up, +Z front). MPFB works in
 * Blender's frame (Z up, -Y front). Blender (x, y, z) = ours (x, -z, y). Rig JSON positions
 * (`default_position`, `offset`) are in Blender's frame and are converted on read.
 */

export type Vec3 = [number, number, number];

export interface RigEnd {
  strategy: 'CUBE' | 'VERTEX' | 'MEAN' | 'XYZ' | string;
  cube_name?: string;
  vertex_index?: number;
  vertex_indices?: number[];
  offset?: number[];
  default_position: number[];
}
export interface RigBoneDef {
  head: RigEnd;
  tail: RigEnd;
  parent: string;
  roll: number;
  roll_strategy?: string;
}
export type RigDefinition = Record<string, RigBoneDef>;

export interface FittedBone {
  name: string;
  parent: string;
  /** metres, Y up */
  head: Vec3;
  tail: Vec3;
  /** Blender edit-bone roll (radians) */
  roll: number;
  /** edit-bone rest matrix in our frame, row-major 4x4 (rotation from vec_roll_to_mat3, translation = head) */
  matrix: number[];
}

/** vertex groups as inclusive [start, end] ranges (base.meta.json) */
export type VertexGroups = Record<string, number[][]>;

const blenderToOurs = (v: ArrayLike<number>): Vec3 => [v[0]!, v[2]!, -v[1]!];

export class RigFitter {
  readonly order: string[];
  private readonly cubeRanges: [name: string, ranges: number[][]][];

  constructor(
    readonly rig: RigDefinition,
    groups: VertexGroups,
    /** MPFB's relative_scale; 1 for a figure made with scale 0.1 */
    readonly relativeScale = 1,
  ) {
    // MPFB walks rig_definition.keys() in JSON order; keep it (the output order does not matter
    // for positions, but bones are created parent-first in that order)
    this.order = Object.keys(rig);
    // rig.py 893-898: every vertex group whose name contains "joint" is a cube
    this.cubeRanges = Object.entries(groups).filter(([n]) => n.includes('joint'));
  }

  /** rig.py 932-938: mean of each cube group's vertices. `pos` is x,y,z per vertex in our frame. */
  cubes(pos: ArrayLike<number>): Map<string, Vec3> {
    const out = new Map<string, Vec3>();
    for (const [name, ranges] of this.cubeRanges) {
      let sx = 0;
      let sy = 0;
      let sz = 0;
      let n = 0;
      for (const [a, b] of ranges) {
        for (let i = a!; i <= b!; i++) {
          sx += pos[i * 3]!;
          sy += pos[i * 3 + 1]!;
          sz += pos[i * 3 + 2]!;
          n++;
        }
      }
      out.set(name, [sx / n, sy / n, sz / n]);
    }
    return out;
  }

  /** rig.py 272-300 */
  location(end: RigEnd, cubes: Map<string, Vec3>, pos: ArrayLike<number>): Vec3 {
    const vert = (i: number): Vec3 | undefined =>
      i >= 0 && i * 3 + 2 < pos.length ? [pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!] : undefined;
    let loc: Vec3 | undefined;
    switch (end.strategy) {
      case 'CUBE':
        loc = cubes.get(end.cube_name ?? '');
        break;
      case 'VERTEX':
        loc = vert(end.vertex_index ?? -1);
        break;
      case 'MEAN': {
        const idx = end.vertex_indices ?? [];
        const vs = idx.map(vert);
        if (idx.length > 0 && vs.every((v) => v)) {
          loc = [0, 1, 2].map((k) => vs.reduce((s, v) => s + v![k]!, 0) / vs.length) as Vec3;
        }
        break;
      }
      case 'XYZ': {
        // per-channel vertices, indexed in Blender's axis order
        const idx = end.vertex_indices ?? [];
        if (idx.length >= 3) {
          const vs = idx.slice(0, 3).map(vert);
          if (vs.every((v) => v)) {
            const b = vs.map((v) => [v![0], -v![2], v![1]]); // to Blender frame
            loc = blenderToOurs([b[0]![0]!, b[1]![1]!, b[2]![2]!]);
          }
        }
        break;
      }
    }
    if (loc && end.offset) {
      const o = blenderToOurs(end.offset);
      loc = [loc[0] + o[0] * this.relativeScale, loc[1] + o[1] * this.relativeScale, loc[2] + o[2] * this.relativeScale];
    }
    return loc ?? blenderToOurs(end.default_position);
  }

  /** Fit every bone to the morphed positions (metres, Y up, feet on the ground). */
  fit(pos: ArrayLike<number>): FittedBone[] {
    for (const name of this.order) {
      if (this.rig[name]!.roll_strategy) {
        // not needed by the game_engine rig; refuse rather than guess
        throw new Error(`rig bone ${name}: roll_strategy ${this.rig[name]!.roll_strategy} is not ported`);
      }
    }
    const cubes = this.cubes(pos);
    return this.order.map((name) => {
      const def = this.rig[name]!;
      const head = this.location(def.head, cubes, pos);
      const tail = this.location(def.tail, cubes, pos);
      return { name, parent: def.parent, head, tail, roll: def.roll, matrix: editBoneMatrix(head, tail, def.roll) };
    });
  }
}

/**
 * Blender `vec_roll_to_mat3_normalized` (armature.cc 2743-2870). `nor` is a unit vector in
 * Blender's frame; returns the 3x3 as Blender stores it: m[column][row].
 */
export function vecRollToMat3Normalized(nor: Vec3, roll: number): number[][] {
  const SAFE_THRESHOLD = 6.1e-3;
  const CRITICAL_THRESHOLD = 2.5e-4;
  const THRESHOLD_SQUARED = CRITICAL_THRESHOLD * CRITICAL_THRESHOLD;
  const [x, y, z] = nor;
  let theta = 1.0 + y;
  const thetaAlt = x * x + z * z;
  const b = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  if (theta > SAFE_THRESHOLD || thetaAlt > THRESHOLD_SQUARED) {
    b[0]![1] = -x;
    b[1]![0] = x;
    b[1]![1] = y;
    b[1]![2] = z;
    b[2]![1] = -z;
    if (theta <= SAFE_THRESHOLD) theta = thetaAlt * 0.5 + thetaAlt * thetaAlt * 0.125;
    b[0]![0] = 1 - (x * x) / theta;
    b[2]![2] = 1 - (z * z) / theta;
    b[2]![0] = b[0]![2] = (-x * z) / theta;
  } else {
    b[0]![0] = -1;
    b[1]![1] = -1;
    b[2]![2] = 1;
  }
  const r = axisAngleNormalizedToMat3(nor, roll);
  // mul_m3_m3m3(R, A, B): R[j][k] = sum_i A[i][k] * B[j][i]  (column-major: R = A * B)
  const out = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let j = 0; j < 3; j++)
    for (let k = 0; k < 3; k++) out[j]![k] = r[0]![k]! * b[j]![0]! + r[1]![k]! * b[j]![1]! + r[2]![k]! * b[j]![2]!;
  return out;
}

/** Blender `axis_angle_normalized_to_mat3_ex` (math_rotation_c.cc 1138-1171); m[column][row]. */
export function axisAngleNormalizedToMat3(axis: Vec3, angle: number): number[][] {
  const s = Math.sin(angle);
  const c = Math.cos(angle);
  const ico = 1.0 - c;
  const nsi = [axis[0] * s, axis[1] * s, axis[2] * s];
  const n00 = axis[0] * axis[0] * ico;
  const n01 = axis[0] * axis[1] * ico;
  const n11 = axis[1] * axis[1] * ico;
  const n02 = axis[0] * axis[2] * ico;
  const n12 = axis[1] * axis[2] * ico;
  const n22 = axis[2] * axis[2] * ico;
  return [
    [n00 + c, n01 + nsi[2]!, n02 - nsi[1]!],
    [n01 - nsi[2]!, n11 + c, n12 + nsi[0]!],
    [n02 + nsi[1]!, n12 - nsi[0]!, n22 + c],
  ];
}

/**
 * Edit-bone rest matrix (Blender `ED_armature_ebone_to_mat4`: rotation from vec_roll_to_mat3 of
 * tail - head, translation = head), computed in Blender's frame and returned in ours, row-major.
 */
export function editBoneMatrix(head: Vec3, tail: Vec3, roll: number): number[] {
  // ours -> Blender: (x, y, z) -> (x, -z, y)
  const d: Vec3 = [tail[0] - head[0], -(tail[2] - head[2]), tail[1] - head[1]];
  const len = Math.hypot(d[0], d[1], d[2]);
  const nor: Vec3 = len > 0 ? [d[0] / len, d[1] / len, d[2] / len] : [0, 1, 0];
  const m = vecRollToMat3Normalized(nor, roll); // m[col][row], Blender frame
  // Blender-frame rotation as row-major R[row][col]
  const R = (r: number, c: number) => m[c]![r]!;
  // ours = C * blender with C = [[1,0,0],[0,0,1],[0,-1,0]]; M_ours = C * M_b * C^T
  const C = [
    [1, 0, 0],
    [0, 0, 1],
    [0, -1, 0],
  ];
  const out = new Array<number>(16).fill(0);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) s += C[i]![a]! * R(a, b) * C[j]![b]!;
      out[i * 4 + j] = s;
    }
  out[3] = head[0];
  out[7] = head[1];
  out[11] = head[2];
  out[15] = 1;
  return out;
}
