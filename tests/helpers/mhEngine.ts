/*
 * The MakeHuman engine in Node, straight from a built pack (MH_PACK_DIR): the same EngineCore the
 * worker runs, wrapped as the `MhEngine` the app's mannequin code takes.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { EngineBody, MhEngine } from '../../src/makehuman/client';
import { EngineCore, type BodyInput, type EngineAssets } from '../../src/makehuman/engineCore';
import type { RigDefinition } from '../../src/makehuman/joints';
import { defaultMacroInfo } from '../../src/makehuman/macro';
import { parseWeights } from '../../src/makehuman/mesh';
import type { TargetCatalogue } from '../../src/makehuman/modifiers';
import { parseBase, parseTarget, targetPath } from '../../src/makehuman/pack';

export const MH_PACK_DIR = process.env.MH_PACK_DIR || undefined;

const ab = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

export function makeCore(dir: string): EngineCore {
  const json = <T>(f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as T;
  const assets: EngineAssets = {
    base: parseBase(ab(readFileSync(join(dir, 'base.bin')))),
    meta: json<EngineAssets['meta']>('base.meta.json'),
    rig: json<RigDefinition>('rig.game_engine.json'),
    weights: parseWeights(ab(readFileSync(join(dir, 'weights.game_engine.bin')))),
    catalogue: json<TargetCatalogue>('target.json'),
  };
  return new EngineCore(assets, async (name) => parseTarget(ab(gunzipSync(readFileSync(join(dir, targetPath(name)))))));
}

export async function computeBody(core: EngineCore, input: BodyInput): Promise<EngineBody> {
  return { ...(await core.compute(input)), bytesFetched: 0 };
}

/** What `loadMakeHuman()` resolves to in the browser. */
export async function makeNodeEngine(dir: string): Promise<{ engine: MhEngine; core: EngineCore }> {
  const core = makeCore(dir);
  const t = core.topology;
  const neutral = await computeBody(core, { macro: defaultMacroInfo(), details: [] });
  const engine: MhEngine = {
    topology: {
      renderToMh: t.renderToMh,
      index: t.index,
      skinIndex: t.skinIndex,
      skinWeight: t.skinWeight,
      boneOrder: core.boneOrder,
      parents: core.boneOrder.map((b) => core.assets.rig[b]!.parent),
      trimmedVertices: t.trimmedVertices,
    },
    neutral,
    initMs: 0,
  };
  return { engine, core };
}
