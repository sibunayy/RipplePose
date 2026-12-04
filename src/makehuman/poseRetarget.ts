/*
 * Moving a pose from MakeHuman's 163-bone "default" rig onto RipplePose's 53-bone game_engine
 * skeleton. RipplePose's own design (MPFB has no such mapping: it loads BVH poses on the default
 * rig only, animationservice.py 30-95). Input is MPFB's own result: every default bone's world
 * matrix at rest and posed, as MPFB leaves them after `import_bvh_file_as_pose`
 * (scripts/mh-golden/make_golden.py, GOLDEN_POSES).
 *
 * For each game_engine bone:
 *   - its head and tail are points on the body; each is carried by the default bone that holds it
 *     (T = M_posed · M_rest⁻¹ of that bone), which gives where MPFB puts that segment;
 *   - its twist comes from the default bone at its head (the world rotation MPFB gave that bone);
 *   - a final swing turns the bone onto the exact MPFB direction;
 *   - a bone several bones hang from (pelvis, upper chest, hands) is instead turned to fit its tail
 *     and its children's joints together (least squares). MakeHuman's default rig has bones ours
 *     lacks there — hip bones, an upper-spine bone (spine01), the hand's metacarpals — that move
 *     those joints on their own; fitting them together keeps the legs, shoulders, neck and fingers
 *     closest to MPFB (worst joint 33 mm over the 41 poses, against 99 mm with the plain rule).
 * The result is each VRM bone's local rotation on top of its rest rotation (the pose format of
 * applyBody), plus the hips offset MPFB's pose gives.
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE).
 */
import * as THREE from 'three';

export type Vec3 = [number, number, number];

export interface RigBone {
  name: string;
  parent: string | null;
  head: Vec3;
  tail: Vec3;
}

/** One default-rig bone: world matrices (row-major 4×4, Y up, metres). */
export interface DefaultBonePose {
  name: string;
  parent: string | null;
  head: Vec3;
  tail: Vec3;
  /** rest matrix the pose is relative to (MPFB's import replaces the bone rolls, so after the import) */
  rest: ArrayLike<number>;
  posed: ArrayLike<number>;
}

export interface Chain {
  /** default bone at the game_engine bone's head (gives its twist) */
  first: string;
  /** default bone holding the game_engine bone's tail */
  last: string;
}

const v3 = (a: Vec3) => new THREE.Vector3(a[0], a[1], a[2]);
const rowMajor = (m: ArrayLike<number>) => new THREE.Matrix4().set(...(Array.from({ length: 16 }, (_, i) => m[i]!) as Parameters<THREE.Matrix4['set']>));

function distToSegment(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const ab = b.clone().sub(a);
  const t = THREE.MathUtils.clamp(p.clone().sub(a).dot(ab) / Math.max(ab.lengthSq(), 1e-12), 0, 1);
  return a.clone().addScaledVector(ab, t).distanceTo(p);
}

/**
 * Which default bones carry each game_engine bone, from the rest positions alone: `first` starts
 * at the same joint and points the same way; `last` is `first` or a descendant whose segment the
 * game_engine tail lies on (nearest). A bone with no default bone at its head is left out.
 */
export function findChains(ge: readonly RigBone[], def: readonly Pick<DefaultBonePose, 'name' | 'parent' | 'head' | 'tail'>[]): Map<string, Chain> {
  const children = new Map<string, string[]>();
  for (const d of def) if (d.parent) children.set(d.parent, [...(children.get(d.parent) ?? []), d.name]);
  const byName = new Map(def.map((d) => [d.name, d]));
  const out = new Map<string, Chain>();
  for (const g of ge) {
    const h = v3(g.head);
    const dir = v3(g.tail).sub(h).normalize();
    let first: string | undefined;
    let best = -Infinity;
    for (const d of def) {
      if (v3(d.head).distanceTo(h) > 0.002) continue;
      const score = v3(d.tail).sub(v3(d.head)).normalize().dot(dir);
      if (score > best) [best, first] = [score, d.name];
    }
    if (!first) continue; // the game_engine Root (on the ground): no default bone, stays at rest
    const t = v3(g.tail);
    let last = first;
    let bestD = Infinity;
    const walk = (n: string, depth: number) => {
      const d = byName.get(n)!;
      const dist = distToSegment(t, v3(d.head), v3(d.tail));
      if (dist < bestD - 1e-6) [bestD, last] = [dist, n];
      if (depth < 4) for (const c of children.get(n) ?? []) walk(c, depth + 1);
    };
    walk(first, 0);
    out.set(g.name, { first, last });
  }
  return out;
}

/**
 * Rotation R minimising Σ |R·p_i − q_i|² (Horn's quaternion method: the eigenvector of the
 * largest eigenvalue of his 4×4 matrix, found by Jacobi rotations).
 */
export function bestRotation(p: readonly THREE.Vector3[], q: readonly THREE.Vector3[]): THREE.Quaternion {
  let sxx = 0, sxy = 0, sxz = 0, syx = 0, syy = 0, syz = 0, szx = 0, szy = 0, szz = 0;
  p.forEach((a, i) => {
    const b = q[i]!;
    sxx += a.x * b.x; sxy += a.x * b.y; sxz += a.x * b.z;
    syx += a.y * b.x; syy += a.y * b.y; syz += a.y * b.z;
    szx += a.z * b.x; szy += a.z * b.y; szz += a.z * b.z;
  });
  const N = [
    [sxx + syy + szz, syz - szy, szx - sxz, sxy - syx],
    [syz - szy, sxx - syy - szz, sxy + syx, szx + sxz],
    [szx - sxz, sxy + syx, -sxx + syy - szz, syz + szy],
    [sxy - syx, szx + sxz, syz + szy, -sxx - syy + szz],
  ];
  const V = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = 0;
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) off += N[i]![j]! ** 2;
    if (off < 1e-30) break;
    for (let i = 0; i < 4; i++)
      for (let j = i + 1; j < 4; j++) {
        if (Math.abs(N[i]![j]!) < 1e-300) continue;
        const theta = (N[j]![j]! - N[i]![i]!) / (2 * N[i]![j]!);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const sn = t * c;
        for (let k = 0; k < 4; k++) {
          const a = N[k]![i]!, b = N[k]![j]!;
          N[k]![i] = c * a - sn * b;
          N[k]![j] = sn * a + c * b;
        }
        for (let k = 0; k < 4; k++) {
          const a = N[i]![k]!, b = N[j]![k]!;
          N[i]![k] = c * a - sn * b;
          N[j]![k] = sn * a + c * b;
        }
        for (let k = 0; k < 4; k++) {
          const a = V[k]![i]!, b = V[k]![j]!;
          V[k]![i] = c * a - sn * b;
          V[k]![j] = sn * a + c * b;
        }
      }
  }
  let best = 0;
  for (let i = 1; i < 4; i++) if (N[i]![i]! > N[best]![best]!) best = i;
  // Horn's quaternion is (w, x, y, z)
  return new THREE.Quaternion(V[1]![best]!, V[2]![best]!, V[3]![best]!, V[0]![best]!).normalize();
}

export interface RetargetResult {
  /** game_engine bone -> local rotation on top of its rest local rotation (x, y, z, w) */
  local: Map<string, [number, number, number, number]>;
  /** where MPFB's pose moves the pelvis head (metres, world) */
  pelvisOffset: Vec3;
  /** per game_engine bone, the posed head and tail MPFB gives (for checks) */
  targets: Map<string, { head: THREE.Vector3; tail: THREE.Vector3 }>;
  /** per game_engine bone, the posed world rotation chosen (for checks) */
  world: Map<string, THREE.Quaternion>;
  /** bones turned by the least-squares fit (several children) rather than onto MPFB's direction */
  fitted: Set<string>;
}

/**
 * `geRestWorld` are the game_engine bones' rest world rotations in RipplePose's skeleton (the
 * bones' own axes), in `ge` order with parents before children.
 */
export function retarget(
  ge: readonly RigBone[],
  geRestWorld: ReadonlyMap<string, THREE.Quaternion>,
  def: readonly DefaultBonePose[],
  chains: ReadonlyMap<string, Chain>,
  pelvis = 'pelvis',
): RetargetResult {
  const T = new Map<string, THREE.Matrix4>();
  for (const d of def) T.set(d.name, rowMajor(d.posed).multiply(rowMajor(d.rest).invert()));
  const rotOf = (m: THREE.Matrix4) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(m));
  const posedWorld = new Map<string, THREE.Quaternion>();
  const local = new Map<string, [number, number, number, number]>();
  const targets = new Map<string, { head: THREE.Vector3; tail: THREE.Vector3 }>();
  let pelvisOffset: Vec3 = [0, 0, 0];
  const fitted = new Set<string>();
  for (const g of ge) {
    const c = chains.get(g.name);
    const rest = geRestWorld.get(g.name)!;
    let world: THREE.Quaternion;
    if (!c) {
      // not carried by any default bone (the game_engine Root): stays at rest relative to its parent
      const pr = g.parent ? geRestWorld.get(g.parent)! : new THREE.Quaternion();
      const pp = g.parent ? posedWorld.get(g.parent)! : new THREE.Quaternion();
      world = pp.clone().multiply(pr.clone().invert()).multiply(rest);
    } else {
      const tf = T.get(c.first)!;
      const tl = T.get(c.last)!;
      const head = v3(g.head).applyMatrix4(tf);
      const tail = v3(g.tail).applyMatrix4(tl);
      targets.set(g.name, { head, tail });
      if (g.name === pelvis) pelvisOffset = head.clone().sub(v3(g.head)).toArray() as Vec3;
      const D = rotOf(tf);
      const kids = ge.filter((k) => k.parent === g.name && chains.has(k.name));
      if (kids.length >= 2) {
        // a bone several bones hang from: turn it so its tail and its children's joints land as
        // close as they can to where MPFB puts them
        const P = [v3(g.tail).sub(v3(g.head))];
        const Q = [tail.clone().sub(head)];
        for (const k of kids) {
          P.push(v3(k.head).sub(v3(g.head)));
          Q.push(v3(k.head).applyMatrix4(T.get(chains.get(k.name)!.first)!).sub(head));
        }
        world = bestRotation(P, Q).multiply(rest);
        fitted.add(g.name);
      } else {
        const restDir = v3(g.tail).sub(v3(g.head)).normalize();
        const swing = new THREE.Quaternion().setFromUnitVectors(restDir.clone().applyQuaternion(D).normalize(), tail.clone().sub(head).normalize());
        world = swing.multiply(D).multiply(rest);
      }
    }
    posedWorld.set(g.name, world);
    // local delta q: world = parentWorld · restLocal · q, restLocal = parentRest⁻¹ · rest
    const parentRest = g.parent ? geRestWorld.get(g.parent)! : new THREE.Quaternion();
    const parentPosed = g.parent ? posedWorld.get(g.parent)! : new THREE.Quaternion();
    const q = rest.clone().invert().multiply(parentRest).multiply(parentPosed.clone().invert()).multiply(world).normalize();
    local.set(g.name, [q.x, q.y, q.z, q.w]);
  }
  return { local, pelvisOffset, targets, world: posedWorld, fitted };
}
