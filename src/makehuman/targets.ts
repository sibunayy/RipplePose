/*
 * Target engine: base mesh + sum of (weight x target delta), the way MPFB mixes Blender shape keys.
 *
 * Port of MPFB 2.0.18 `services/targetservice.py`:
 *   - target loading, lines 722-836 (sparse "index dx dy dz" deltas, scale_factor 0.1)
 *   - `reapply_macro_details`, lines 1158-1206 (the stack replaces the previous macro targets)
 * and `services/humanservice.py` 1504-1570 + `objectservice.py` 828-853, 898-925: with
 * feet_on_ground the figure is lifted by its lowest *body* vertex (index < 13380), recomputed after
 * every change. Blender relative shape keys add value x (key - basis) to the basis; that is all a
 * target is here, too.
 *
 * MPFB is GPL-3.0-or-later, (c) the MakeHuman Community; this port is distributed under the same
 * licence (see LICENSE).
 *
 * RipplePose specifics (not behaviour changes): targets are fetched lazily and kept in an LRU cache;
 * a new stack is applied incrementally (only the weights that changed), summed in float64 and
 * rebuilt from the base from time to time so rounding can never build up.
 */
import { MH_BODY_VERTEX_COUNT, type MhBase, type MhTarget } from './pack';
import type { TargetStack } from './macro';

/** MPFB's scale_factor: MakeHuman decimetres -> Blender metres. */
export const MH_SCALE = 0.1;

export type TargetLoader = (name: string) => Promise<MhTarget>;

export interface TargetEngineOptions {
  /** LRU budget for decoded targets not in use, in bytes (default 40 MB). */
  cacheBytes?: number;
  /** full rebuild from the base after this many incremental updates (default 64). */
  rebuildEvery?: number;
}

export interface EngineStats {
  cachedTargets: number;
  cachedBytes: number;
  activeTargets: number;
  loads: number;
}

export class TargetEngine {
  readonly base: MhBase;
  private readonly load: TargetLoader;
  private readonly cacheBytes: number;
  private readonly rebuildEvery: number;
  /** decoded targets, Map order = least recently used first */
  private readonly cache = new Map<string, MhTarget>();
  private readonly pending = new Map<string, Promise<MhTarget>>();
  private bytes = 0;
  private loads = 0;
  /** sum in decimetres, MakeHuman space */
  private readonly acc: Float64Array;
  private applied = new Map<string, number>();
  private sinceRebuild = 0;

  constructor(base: MhBase, load: TargetLoader, opts: TargetEngineOptions = {}) {
    this.base = base;
    this.load = load;
    this.cacheBytes = opts.cacheBytes ?? 40 * 1024 * 1024;
    this.rebuildEvery = opts.rebuildEvery ?? 64;
    this.acc = Float64Array.from(base.vertices);
  }

  /** Fetch (or reuse) one decoded target. */
  getTarget(name: string): Promise<MhTarget> {
    const hit = this.cache.get(name);
    if (hit) {
      this.cache.delete(name);
      this.cache.set(name, hit);
      return Promise.resolve(hit);
    }
    let p = this.pending.get(name);
    if (!p) {
      p = this.load(name).then(
        (t) => {
          this.pending.delete(name);
          this.loads++;
          this.cache.set(name, t);
          this.bytes += t.bytes;
          // no eviction here: a target loaded for the next stack must survive until it is applied;
          // the cache is trimmed at the end of applyLoaded, when the in-use set is known
          return t;
        },
        (err: unknown) => {
          this.pending.delete(name);
          throw err;
        },
      );
      this.pending.set(name, p);
    }
    return p;
  }

  /** Warm the cache (e.g. the neighbours of the current slider values); errors are ignored. */
  prefetch(names: Iterable<string>): void {
    for (const n of names) if (!this.cache.has(n)) this.getTarget(n).catch(() => {});
  }

  /** Every target of `stack` decoded and ready (so `applyLoaded` can run synchronously). */
  async ensureLoaded(stack: TargetStack): Promise<void> {
    await Promise.all(stack.map(([n]) => this.getTarget(n)));
  }

  isLoaded(stack: TargetStack): boolean {
    return stack.every(([n]) => this.cache.has(n));
  }

  /** Load the stack's targets, then apply it. */
  async apply(stack: TargetStack): Promise<void> {
    await this.ensureLoaded(stack);
    this.applyLoaded(stack);
  }

  /**
   * Make the mesh equal base + sum(weight x delta) over `stack` (all targets must be loaded).
   * Like `reapply_macro_details`, the new stack replaces the old one entirely.
   */
  applyLoaded(stack: TargetStack): void {
    const next = new Map<string, number>();
    for (const [n, w] of stack) next.set(n, (next.get(n) ?? 0) + w);
    if (++this.sinceRebuild >= this.rebuildEvery) {
      this.acc.set(this.base.vertices);
      this.applied = new Map();
      this.sinceRebuild = 0;
    }
    for (const [n, w] of this.applied) if (!next.has(n)) this.add(n, -w);
    for (const [n, w] of next) {
      const dw = w - (this.applied.get(n) ?? 0);
      if (dw !== 0) this.add(n, dw);
    }
    this.applied = next;
    this.evict();
  }

  private add(name: string, w: number): void {
    const t = this.cache.get(name);
    if (!t) throw new Error(`target ${name} is not loaded`);
    const acc = this.acc;
    const { index, delta } = t;
    const s = t.scale * w;
    for (let i = 0, d = 0; i < index.length; i++, d += 3) {
      const v = index[i]! * 3;
      acc[v] += delta[d]! * s;
      acc[v + 1] += delta[d + 1]! * s;
      acc[v + 2] += delta[d + 2]! * s;
    }
  }

  /** Lowest body-vertex height (decimetres, MakeHuman space). */
  lowestBodyY(): number {
    const acc = this.acc;
    let min = Infinity;
    for (let i = 0; i < MH_BODY_VERTEX_COUNT; i++) {
      const y = acc[i * 3 + 1]!;
      if (y < min) min = y;
    }
    return min;
  }

  /**
   * Morphed positions in metres, Y up, +Z front, lifted so the lowest body vertex is at 0
   * (MPFB create_human(feet_on_ground=True, scale=0.1) in a Y-up frame). `lift` (decimetres)
   * overrides that height, for shape changes MPFB makes after creation (expressions).
   */
  positions(out = new Float32Array(this.acc.length), lift = this.lowestBodyY()): Float32Array {
    const acc = this.acc;
    for (let i = 0; i < acc.length; i += 3) {
      out[i] = acc[i]! * MH_SCALE;
      out[i + 1] = (acc[i + 1]! - lift) * MH_SCALE;
      out[i + 2] = acc[i + 2]! * MH_SCALE;
    }
    return out;
  }

  /** Raw morphed positions, MakeHuman space (decimetres, not lifted). */
  rawPositions(): Float64Array {
    return this.acc;
  }

  stats(): EngineStats {
    return { cachedTargets: this.cache.size, cachedBytes: this.bytes, activeTargets: this.applied.size, loads: this.loads };
  }

  /** Drop least-recently-used targets that are not in the current stack until under budget. */
  private evict(): void {
    if (this.bytes <= this.cacheBytes) return;
    for (const [n, t] of this.cache) {
      if (this.bytes <= this.cacheBytes) break;
      if (this.applied.has(n)) continue;
      this.cache.delete(n);
      this.bytes -= t.bytes;
    }
  }
}
