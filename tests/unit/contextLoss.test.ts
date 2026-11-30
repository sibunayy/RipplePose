import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTEXT_RESTORE_TIMEOUT_MS, watchContextLoss } from '../../src/platform/contextLoss';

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
