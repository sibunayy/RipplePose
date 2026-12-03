/*
 * The MakeHuman engine as one object: sliders in, render-ready body out. Runs inside the engine
 * worker (engine.worker.ts) and directly in Node tests. Pure TypeScript, no DOM, no three.js.
 *
 * sliders -> macro.ts stack (+ modifiers.ts details) -> targets.ts mesh -> joints.ts skeleton
 * -> face.ts expression on top (shape only: like MPFB's expression shape keys, added after the rig
 * is fitted, it never moves a joint or the feet).
 *
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE). See the ported files for MPFB citations.
 */
import { calculateTargetStack, type MacroInfo, type MacroName, type TargetStack } from './macro';
import { detailTargetStack, type DetailValue, type TargetCatalogue } from './modifiers';
import { buildRenderTopology, computeNormals, gatherRender, type FaceGroup, type MhWeights, type RenderTopology } from './mesh';
import type { MhBase } from './pack';
import { EXPRESSION_PRESETS, expressionTargetStack, type Expression } from './face';
import { RigFitter, type RigDefinition, type VertexGroups } from './joints';
import { TargetEngine, type EngineStats, type TargetLoader } from './targets';

export interface EngineAssets {
  base: MhBase;
  meta: { vertexGroups: VertexGroups; faceGroups: FaceGroup[] };
  rig: RigDefinition;
  weights: MhWeights;
  catalogue: TargetCatalogue;
}

export interface BodyInput {
  macro: MacroInfo;
  details: DetailValue[];
  /** face units -> weight in [0, 1] (face.ts); absent = no expression */
  expression?: Expression;
}

export interface BodyResult {
  /** render vertices, metres, Y up, +Z front, feet on the ground */
  positions: Float32Array;
  normals: Float32Array;
  /** all 19,158 hm08 vertices (helpers too), same frame: garments are fitted to these (proxy.ts) */
  mhPositions: Float32Array;
  /** per bone in `boneOrder`: head xyz */
  heads: Float32Array;
  /** per bone in `boneOrder`: tail xyz */
  tails: Float32Array;
  /** per bone: MPFB edit-bone rest matrix in our frame, row-major 4x4 */
  matrices: Float32Array;
  /** time spent in the engine for this body, ms */
  engineMs: number;
  stackSize: number;
  stats: EngineStats;
}

const MACROS: MacroName[] = ['gender', 'age', 'muscle', 'weight', 'proportions', 'height', 'cupsize', 'firmness'];
const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class EngineCore {
  readonly topology: RenderTopology;
  readonly boneOrder: string[];
  private readonly targets: TargetEngine;
  private readonly fitter: RigFitter;
  private readonly full: Float32Array<ArrayBuffer>;

  constructor(
    readonly assets: EngineAssets,
    load: TargetLoader,
    cacheBytes?: number,
  ) {
    this.boneOrder = Object.keys(assets.rig);
    this.topology = buildRenderTopology(assets.base, assets.meta.faceGroups, assets.weights, this.boneOrder);
    this.targets = new TargetEngine(assets.base, load, { cacheBytes });
    this.fitter = new RigFitter(assets.rig, assets.meta.vertexGroups);
    this.full = new Float32Array(assets.base.vertexCount * 3);
  }

  stackFor(input: BodyInput): TargetStack {
    return [...calculateTargetStack(input.macro), ...detailTargetStack(this.assets.catalogue, input.details)];
  }

  async compute(input: BodyInput): Promise<BodyResult> {
    const stack = this.stackFor(input);
    const face = input.expression ? expressionTargetStack(input.expression) : [];
    await this.targets.ensureLoaded([...stack, ...face]); // network/decode time is not engine time
    const t0 = now();
    this.targets.applyLoaded(stack);
    const lift = this.targets.lowestBodyY();
    let full = this.targets.positions(this.full, lift);
    const bones = this.fitter.fit(full);
    if (face.length) {
      this.targets.applyLoaded([...stack, ...face]);
      full = this.targets.positions(this.full, lift);
    }
    const { renderToMh, index } = this.topology;
    const positions = gatherRender(full, renderToMh);
    const normals = computeNormals(positions, index);
    const n = bones.length;
    const heads = new Float32Array(n * 3);
    const tails = new Float32Array(n * 3);
    const matrices = new Float32Array(n * 16);
    bones.forEach((b, i) => {
      heads.set(b.head, i * 3);
      tails.set(b.tail, i * 3);
      matrices.set(b.matrix, i * 16);
    });
    const engineMs = now() - t0;
    return { positions, normals, mhPositions: full.slice(), heads, tails, matrices, engineMs, stackSize: stack.length + face.length, stats: this.targets.stats() };
  }

  /** Warm the cache with the targets each main slider would need one small step either way. */
  prefetchNeighbours(input: BodyInput, step = 0.05): void {
    const names = new Set<string>();
    for (const m of MACROS) {
      for (const d of [-step, step]) {
        const v = Math.min(1, Math.max(0, input.macro[m] + d));
        if (v === input.macro[m]) continue;
        for (const [name] of calculateTargetStack({ ...input.macro, [m]: v })) names.add(name);
      }
    }
    // once a face is in use, the other presets' face units too, so switching expression never waits
    if (input.expression && Object.keys(input.expression).length > 0)
      for (const preset of Object.values(EXPRESSION_PRESETS)) for (const [name] of expressionTargetStack(preset)) names.add(name);
    this.targets.prefetch(names);
  }

  stats(): EngineStats {
    return this.targets.stats();
  }
}
