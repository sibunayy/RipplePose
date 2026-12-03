/*
 * Main-thread side of the MakeHuman engine: starts the worker, and turns body changes into at
 * most one engine run per animation frame. A request replaced before it was sent is dropped; a
 * figure only ever waits for its newest body.
 *
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE).
 */
import type { BodyInput, BodyResult } from './engineCore';
import { defaultMacroInfo } from './macro';
import type { WireTopology, WorkerReply, WorkerRequest } from './protocol';

export const MH_PACK_URL = `${import.meta.env.BASE_URL}mh/`;

export type EngineBody = BodyResult & { bytesFetched: number };

export interface MhEngine {
  topology: WireTopology;
  /** the MPFB default body: the skeleton's rest frames and the wardrobe's reference shape */
  neutral: EngineBody;
  initMs: number;
}

/** Live numbers for the dev perf panel and the perf e2e spec. */
export const mhPerf = {
  runs: 0,
  lastEngineMs: 0,
  lastRoundTripMs: 0,
  lastMainMs: 0,
  maxMainMs: 0,
  lastGarmentMs: 0,
  maxGarmentMs: 0,
  lastStack: 0,
  cachedTargets: 0,
  cachedBytes: 0,
  bytesFetched: 0,
  dropped: 0,
  initMs: 0,
};

interface Pending {
  input: BodyInput;
  cb: (r: EngineBody) => void;
}

let worker: Worker | null = null;
let enginePromise: Promise<MhEngine> | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: (r: EngineBody) => void; reject: (e: Error) => void; sent: number }>();
const pending = new Map<string, Pending>();
let inFlight = false;
let frameQueued = false;

function post(msg: WorkerRequest): void {
  worker!.postMessage(msg);
}

function run(input: BodyInput): Promise<EngineBody> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject, sent: performance.now() });
    post({ type: 'body', id, input });
  });
}

/** Starts (once) the worker and computes the neutral body. A failure is not cached. */
export function loadMakeHuman(): Promise<MhEngine> {
  if (enginePromise) return enginePromise;
  const p = new Promise<MhEngine>((resolve, reject) => {
    const w = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module', name: 'makehuman-engine' });
    worker = w;
    w.onerror = (e) => reject(new Error(`MakeHuman engine failed to start: ${e.message}`));
    w.onmessage = (e: MessageEvent<WorkerReply>) => {
      const msg = e.data;
      if (msg.type === 'ready') {
        mhPerf.initMs = msg.initMs;
        run({ macro: defaultMacroInfo(), details: [] }).then(
          (neutral) => resolve({ topology: msg.topology, neutral, initMs: msg.initMs }),
          reject,
        );
        return;
      }
      if (msg.type === 'error' && msg.id === undefined) {
        reject(new Error(msg.message));
        return;
      }
      const job = msg.id !== undefined ? waiting.get(msg.id) : undefined;
      if (!job) return;
      waiting.delete(msg.id!);
      if (msg.type === 'error') {
        job.reject(new Error(msg.message));
        return;
      }
      const r = msg.result;
      mhPerf.runs++;
      mhPerf.lastEngineMs = r.engineMs;
      mhPerf.lastRoundTripMs = performance.now() - job.sent;
      mhPerf.lastStack = r.stackSize;
      mhPerf.cachedTargets = r.stats.cachedTargets;
      mhPerf.cachedBytes = r.stats.cachedBytes;
      mhPerf.bytesFetched = r.bytesFetched;
      job.resolve(r);
    };
    post({ type: 'init', baseUrl: new URL(MH_PACK_URL, location.href).href });
  });
  enginePromise = p;
  p.catch(() => {
    if (enginePromise === p) {
      enginePromise = null;
      worker?.terminate();
      worker = null;
    }
  });
  return p;
}

function schedule(): void {
  if (frameQueued || inFlight || pending.size === 0) return;
  frameQueued = true;
  const go = () => {
    frameQueued = false;
    pump();
  };
  if (typeof requestAnimationFrame === 'function' && document.visibilityState === 'visible') requestAnimationFrame(go);
  else setTimeout(go, 0);
}

function pump(): void {
  if (inFlight) return;
  const first = pending.entries().next();
  if (first.done) return;
  const [key, job] = first.value;
  pending.delete(key);
  inFlight = true;
  run(job.input)
    .then(job.cb, (err: unknown) => console.error('RipplePose: MakeHuman engine run failed', err))
    .finally(() => {
      inFlight = false;
      schedule();
    });
}

/**
 * Ask for `input` for figure `key`; `cb` gets the body once it is computed. A newer request for the
 * same figure made before this one was sent replaces it (its callback is never called).
 */
export function requestBody(key: string, input: BodyInput, cb: (r: EngineBody) => void): void {
  if (pending.has(key)) mhPerf.dropped++;
  pending.delete(key); // re-insert at the back so figures take turns
  pending.set(key, { input, cb });
  void loadMakeHuman().then(schedule, () => {});
}

/** Forget a figure's queued request (on unmount). */
export function cancelBody(key: string): void {
  pending.delete(key);
}

/** Main-thread cost of showing a new body: the body bake, and refitting legacy garments to it. */
export function recordMainThread(bodyMs: number, garmentMs = 0): void {
  mhPerf.lastMainMs = bodyMs;
  if (bodyMs > mhPerf.maxMainMs) mhPerf.maxMainMs = bodyMs;
  mhPerf.lastGarmentMs = garmentMs;
  if (garmentMs > mhPerf.maxGarmentMs) mhPerf.maxGarmentMs = garmentMs;
}

/** Resolves when no body request is queued or running (two quiet frames in a row). */
export async function makeHumanIdle(): Promise<void> {
  const frame = () => new Promise<void>((r) => setTimeout(r, 20));
  let quiet = 0;
  while (quiet < 2) {
    await frame();
    quiet = pending.size === 0 && !inFlight && waiting.size === 0 ? quiet + 1 : 0;
  }
}
