import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CONTEXT_RESTORE_TIMEOUT_MS,
  guardContextLoss,
  retireRestoredRenderer,
  watchContextLoss,
} from '../../src/platform/contextLoss';

function fire(target: EventTarget, type: string) {
  const e = new Event(type, { cancelable: true });
  target.dispatchEvent(e);
  return e;
}

describe('watchContextLoss', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('prevents default on loss so the browser can restore, and reports it', () => {
    const canvas = new EventTarget() as unknown as HTMLCanvasElement;
    const cb = { lost: vi.fn(), restored: vi.fn(), stuck: vi.fn() };
    watchContextLoss(canvas, cb.lost, cb.restored, cb.stuck);
    const e = fire(canvas, 'webglcontextlost');
    expect(e.defaultPrevented).toBe(true);
    expect(cb.lost).toHaveBeenCalledTimes(1);
    expect(cb.restored).not.toHaveBeenCalled();
  });

  it('reports a restore and cancels the stuck timer', () => {
    const canvas = new EventTarget() as unknown as HTMLCanvasElement;
    const cb = { lost: vi.fn(), restored: vi.fn(), stuck: vi.fn() };
    watchContextLoss(canvas, cb.lost, cb.restored, cb.stuck);
    fire(canvas, 'webglcontextlost');
    vi.advanceTimersByTime(CONTEXT_RESTORE_TIMEOUT_MS - 1);
    fire(canvas, 'webglcontextrestored');
    vi.advanceTimersByTime(10_000);
    expect(cb.restored).toHaveBeenCalledTimes(1);
    expect(cb.stuck).not.toHaveBeenCalled();
  });

  it('calls stuck when no restore arrives within 3 s', () => {
    const canvas = new EventTarget() as unknown as HTMLCanvasElement;
    const cb = { lost: vi.fn(), restored: vi.fn(), stuck: vi.fn() };
    watchContextLoss(canvas, cb.lost, cb.restored, cb.stuck);
    expect(CONTEXT_RESTORE_TIMEOUT_MS).toBe(3000);
    fire(canvas, 'webglcontextlost');
    vi.advanceTimersByTime(2999);
    expect(cb.stuck).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(cb.stuck).toHaveBeenCalledTimes(1);
  });

  it('dispose removes listeners and the timer', () => {
    const canvas = new EventTarget() as unknown as HTMLCanvasElement;
    const cb = { lost: vi.fn(), restored: vi.fn(), stuck: vi.fn() };
    const dispose = watchContextLoss(canvas, cb.lost, cb.restored, cb.stuck);
    fire(canvas, 'webglcontextlost');
    dispose();
    vi.advanceTimersByTime(10_000);
    fire(canvas, 'webglcontextrestored');
    fire(canvas, 'webglcontextlost');
    expect(cb.stuck).not.toHaveBeenCalled();
    expect(cb.restored).not.toHaveBeenCalled();
    expect(cb.lost).toHaveBeenCalledTimes(1);
  });
});

describe('watchContextLoss after a restore', () => {
  it('stops watching: a loss forced while retiring the old canvas is not a new loss', () => {
    const canvas = new EventTarget() as unknown as HTMLCanvasElement;
    const cb = { lost: vi.fn(), restored: vi.fn(), stuck: vi.fn() };
    watchContextLoss(canvas, cb.lost, cb.restored, cb.stuck);
    fire(canvas, 'webglcontextlost');
    fire(canvas, 'webglcontextrestored');
    fire(canvas, 'webglcontextlost');
    expect(cb.lost).toHaveBeenCalledTimes(1);
    expect(cb.restored).toHaveBeenCalledTimes(1);
  });
});

function fakeRenderer(lost = false) {
  const ctx = { lost, isContextLost: () => ctx.lost };
  const force = vi.fn(() => {
    if (ctx.lost) throw new Error('INVALID_OPERATION: loseContext: context already lost');
    ctx.lost = true;
  });
  return { ctx, force, renderer: { getContext: () => ctx, forceContextLoss: force } };
}

describe('guardContextLoss', () => {
  it('loses a live context', () => {
    const { ctx, force, renderer } = fakeRenderer();
    guardContextLoss(renderer).forceContextLoss();
    expect(force).toHaveBeenCalledTimes(1);
    expect(ctx.lost).toBe(true);
  });

  it('never loses a context that is already lost', () => {
    const { force, renderer } = fakeRenderer(true);
    expect(() => guardContextLoss(renderer).forceContextLoss()).not.toThrow();
    expect(force).not.toHaveBeenCalled();
  });
});

describe('retireRestoredRenderer', () => {
  it('loses the restored context so disposing pre-loss objects deletes nothing on it', () => {
    const { ctx, force, renderer } = fakeRenderer(false);
    retireRestoredRenderer(renderer);
    expect(force).toHaveBeenCalledTimes(1);
    expect(ctx.lost).toBe(true);
  });

  it('leaves an already lost context alone', () => {
    const { force, renderer } = fakeRenderer(true);
    retireRestoredRenderer(renderer);
    expect(force).not.toHaveBeenCalled();
  });
});
