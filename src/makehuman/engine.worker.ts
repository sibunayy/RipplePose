/*
 * The MakeHuman engine's Web Worker: owns the pack, the target cache and EngineCore, and turns
 * body requests into render-ready buffers that are transferred (not copied) back.
 *
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE).
 */
/// <reference lib="webworker" />
import { EngineCore, type BodyInput, type EngineAssets } from './engineCore';
import { parseWeights } from './mesh';
import type { TargetCatalogue } from './modifiers';
import { parseBase, parseTarget, targetPath } from './pack';
import { PackLoader } from './packLoader';
import type { RigDefinition } from './joints';
import type { WorkerReply, WorkerRequest } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

let core: EngineCore | null = null;
let loader: PackLoader | null = null;

function reply(msg: WorkerReply, transfer: Transferable[] = []): void {
  self.postMessage(msg, transfer);
}

async function init(baseUrl: string, cacheBytes?: number): Promise<void> {
  const t0 = performance.now();
  loader = new PackLoader(baseUrl);
  const manifest = await loader.init();
  const l = loader;
  const [baseBuf, meta, rig, weightsBuf, catalogue] = await Promise.all([
    l.get('base.bin.gz'),
    l.json<EngineAssets['meta']>('base.meta.json'),
    l.json<RigDefinition>('rig.game_engine.json'),
    l.get('weights.game_engine.bin.gz'),
    l.json<TargetCatalogue>('target.json'),
  ]);
  const assets: EngineAssets = { base: parseBase(baseBuf), meta, rig, weights: parseWeights(weightsBuf), catalogue };
  core = new EngineCore(assets, async (name) => parseTarget(await l.get(targetPath(name))), cacheBytes);
  // the neutral body's targets come with the first load (they are also precached by the PWA)
  await Promise.all(manifest.precache.filter((p) => p.startsWith('targets/')).map((p) => l.get(p).catch(() => undefined)));
  const t = core.topology;
  const parents = core.boneOrder.map((b) => rig[b]!.parent);
  const renderToMh = t.renderToMh.slice();
  const index = t.index.slice();
  const skinIndex = t.skinIndex.slice();
  const skinWeight = t.skinWeight.slice();
  reply(
    {
      type: 'ready',
      topology: { renderToMh, index, skinIndex, skinWeight, boneOrder: core.boneOrder, parents, trimmedVertices: t.trimmedVertices },
      initMs: performance.now() - t0,
      bytesFetched: l.bytesFetched,
    },
    [renderToMh.buffer, index.buffer, skinIndex.buffer, skinWeight.buffer],
  );
}

async function body(id: number, input: BodyInput): Promise<void> {
  if (!core) throw new Error('engine not initialised');
  const r = await core.compute(input);
  reply(
    { type: 'body', id, result: { ...r, bytesFetched: loader?.bytesFetched ?? 0 } },
    [r.positions.buffer, r.normals.buffer, r.mhPositions.buffer, r.heads.buffer, r.tails.buffer, r.matrices.buffer],
  );
  core.prefetchNeighbours(input);
}

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  const run = msg.type === 'init' ? init(msg.baseUrl, msg.cacheBytes) : body(msg.id, msg.input);
  run.catch((err: unknown) => {
    reply({ type: 'error', id: msg.type === 'body' ? msg.id : undefined, message: err instanceof Error ? err.message : String(err) });
  });
};
