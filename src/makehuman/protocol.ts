/*
 * Messages between the main thread (client.ts) and the engine worker (engine.worker.ts).
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE).
 */
import type { BodyInput, BodyResult } from './engineCore';

export interface WireTopology {
  renderToMh: Uint16Array;
  index: Uint16Array | Uint32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  boneOrder: string[];
  /** parent bone name per bone ('' for a root) */
  parents: string[];
  trimmedVertices: number;
}

export type WorkerRequest =
  | { type: 'init'; baseUrl: string; cacheBytes?: number }
  | { type: 'body'; id: number; input: BodyInput };

export type WorkerReply =
  | { type: 'ready'; topology: WireTopology; initMs: number; bytesFetched: number }
  | { type: 'body'; id: number; result: BodyResult & { bytesFetched: number } }
  | { type: 'error'; id?: number; message: string };
